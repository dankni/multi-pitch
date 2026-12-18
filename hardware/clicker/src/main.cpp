#include <Arduino.h>
/*
  Bluetooth Clicker for the multi-pitch.com training apps
  Two boards, picked by the PlatformIO env:
    clicker  ESP32-C3 SuperMini + 0.96" SSD1306 OLED + KY-040 rotary encoder (dial)
    compact  XIAO ESP32C3 (or compact-c6, the XIAO ESP32C6), the same OLED, a bare EC11 dial, Fall/Flash/Tick buttons,
             lock switch, piezo, NFC board, battery (hardware/climb-clicker-compact.html)

  Switched on under the cog in Gym Session, Outside, Tick List (Gilford) or
  Dans Loft as "Bluetooth clicker" (website/training/common/clicker.js).
  It works like the Bangle watch's Climb Log app, without heart rate or height:

    ladder mode (gym, outside, Dans Loft): turn = move up/down the grades or routes,
                press = tick it. Turning past the top asks the phone for a harder grade.
    panel mode  (Gilford): turn = move through the routes, panel by panel,
                press = tick it, or take the tick back.
    Long press  = menu: Back / Undo last / <other ladder> / Finish session / Power off
    Press while off = wake (turn, on the XIAO ESP32C6)
    Compact: Tick = a press of the dial, Flash and Fall mark the one on show. Menu > Test,
             with no session running, shows every input; hold the dial to leave it.

    Compact, with no phone: press on the idle screen to pick an app and log a session here. It is
    kept in flash, and FINISH puts it on the NFC board as a link the app opens as a finished session:
      /training/<app>/#clicker=<id>.<start, epoch seconds or 0>.<minutes long>.<minutes since>.<marks>
      marks joined by -, each t (tick), b (flash) or f (fall) and its key: tV3-fV3-bV4
    The start is 0 until a phone has given it the time ("now" in hi); till then the minutes since
    are kept up to date on the tag, asleep too.

  Wiring (clicker; compact's is in its build sheet, pins below):
    OLED   GND->G   VDD->3.3   SCK->GPIO6   SDA->GPIO5
    Dial   GND->G   +->3.3     CLK->GPIO3   DT->GPIO4   SW->GPIO1

  Protocol (BLE Nordic UART Service, one line of JSON each way, ending \n):
    Phone -> clicker:
      {"t":"hi","id":<session>,"ev":<n>,"now":<epoch seconds>}      after connecting: send anything not yet had, then hello
      {"t":"state","m":"ladder","s":"running","id":..,"ev":..,"l":"boulder",
         "a":"boulder",      the app's page, its ladders or panels kept for a session with no phone
         "L":[{"k":"boulder","n":"Bouldering","r":[["V3","V3",2],...]}]}
      {"t":"state","m":"panel","s":"running","id":..,"ev":..,"n":5,"of":24,
         "P":[[[1,"4 Yellow",0],[2,"5+ Orange",1],...],...]}
    Clicker -> phone (each numbered q from 0 per session, kept till the phone's ev passes it):
      {"t":"add","g":KEY,"q":0}  {"t":"undo","g":KEY,"q":1}  {"t":"tab","l":"sport","q":2}
      {"t":"harder","l":"boulder","q":3}  {"t":"tick","r":7,"on":1,"q":4}  {"t":"finish","q":5}
      {"t":"hello"}
    Flash and Fall, only once a state has "f":1 (Track Falls or Ascent Style is on).
    Without it Flash goes as a plain add or tick, and Fall sends nothing:
      {"t":"add","g":KEY,"s":"flash"}  {"t":"tick","r":7,"on":1,"s":"flash"}
      {"t":"fall","g":KEY}  {"t":"fall","r":7}  {"t":"undo","g":KEY,"s":"fall"}
*/

#include <NimBLEDevice.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include "esp_sleep.h"
#include "driver/gpio.h"
#ifdef COMPACT
#include <Preferences.h>
#include <sys/time.h>
#endif

// ---------- Pins ----------
#ifdef COMPACT           // the XIAO's pads, so the C3 and C6 share them
#define PIN_BUZZER D0
#define PIN_BATT   D1     // half the battery's volts
#define PIN_CLK    D2
#define PIN_SW     D3
#define PIN_SDA    D4
#define PIN_SCL    D5
#define PIN_FALL   D6
#define PIN_DT     D7
#define PIN_LOCK   D8
#define PIN_FLASH  D9     // also BOOT on the C3
#define PIN_TICK   D10
#else
#define PIN_SDA   5
#define PIN_SCL   6
#define PIN_CLK   3
#define PIN_DT    4
#define PIN_SW    1     // must be GPIO 0-5 so it can wake the chip from sleep
#endif
#ifdef CONFIG_IDF_TARGET_ESP32C6
#include "driver/rtc_io.h"
#define WAKE_ON_TURN        // only D0-D2 can wake a C6, so a turn of the dial does
#define WAKE_CAUSE ESP_SLEEP_WAKEUP_EXT1
#else
#define WAKE_CAUSE ESP_SLEEP_WAKEUP_GPIO
#endif

// ---------- Settings ----------
#define DEVICE_NAME      "Clicker"    // the app looks for a name starting with this
#ifdef COMPACT
#define DIAL_REVERSE     1
#else
#define DIAL_REVERSE     0            // set to 1 if turning right moves backwards
#endif
#define DIAL_HALF_STEP   0            // set to 1 if it takes two clicks to move one step
#define LONG_PRESS_MS    700          // hold this long to open the menu
#define AUTO_OFF_MIN     10           // minutes without use before sleeping (0 = never)
#define MENU_TIMEOUT_MS  10000        // menu closes itself after this long
#define TEST_TIMEOUT_MS  300000

// Compact only
#ifndef HAS_BATTERY
#define HAS_BATTERY      0            // set in platformio.ini once one is soldered in
#endif
#define BEEPS            1            // 0 = silent
#define LOCKED_LEVEL     LOW          // HIGH if the padlock shows at the wrong end of the switch
#define BATT_EMPTY_MV    3300         // sleeps below this
#define NFC_PREFIX       0x02         // NDEF's code for "https://www."
#define NFC_URL          "multi-pitch.com/training/"

#define NUS_SERVICE "6E400001-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_RX      "6E400002-B5A3-F393-E0A9-E50E24DCCA9E"
#define NUS_TX      "6E400003-B5A3-F393-E0A9-E50E24DCCA9E"

#define I2C_HZ 400000    // the NFC board misreads at 100 kHz, which the OLED would leave it at
Adafruit_SSD1306 oled(128, 64, &Wire, -1, I2C_HZ, I2C_HZ);
NimBLEServer* server = nullptr;
NimBLECharacteristic* txChar = nullptr;

// =====================================================================
//  Kept through deep sleep (RTC memory) - lost only if the power goes
// =====================================================================

#define STATE_MAX  2560
#define SENT_MAX   32
#define SENT_LEN   64
#define MINE_MAX   32
#define KEY_LEN    20
#define LADDER_MAX 8
#define MINE_FALL  0x80     // on mineLadder: a fall, not a tick

RTC_DATA_ATTR char     rtcState[STATE_MAX];        // the phone's last state, as JSON
RTC_DATA_ATTR uint16_t rtcStateLen = 0;
RTC_DATA_ATTR char     sentId[32] = "";            // the session the sent list is for
RTC_DATA_ATTR uint32_t sentN = 0;                  // the next one's number
RTC_DATA_ATTR uint8_t  sentCount = 0;
RTC_DATA_ATTR uint32_t sentQ[SENT_MAX];
RTC_DATA_ATTR char     sentLine[SENT_MAX][SENT_LEN];
RTC_DATA_ATTR uint8_t  mineCount = 0;              // ticked here, latest last, for undo
RTC_DATA_ATTR uint8_t  mineLadder[MINE_MAX];
RTC_DATA_ATTR char     mineKey[MINE_MAX][KEY_LEN];
RTC_DATA_ATTR int16_t  pick[LADDER_MAX];           // the row on show, by ladder
RTC_DATA_ATTR int16_t  pickPanel = 0;              // the route on show, counted across all panels

// ---------- The phone's state ----------
JsonDocument doc;
bool haveState = false;
char stateId[32] = "";

// ---------- Shared with BLE callbacks ----------
volatile bool connected = false;
volatile bool dirty     = true;
volatile uint16_t connHandle = 0;
SemaphoreHandle_t rxLock;
std::string rxPending;      // written by the BLE task, read in loop()
bool linked = false;        // the app has said hi, not just anything connected

// ---------- UI state ----------
enum Screen { MAIN, MENU, CONFIRM_FINISH, TEST, START, CONFIRM_REPLACE };
Screen screen = MAIN;

enum Item { I_BACK, I_UNDO, I_LADDER, I_FINISH, I_TEST, I_POWER };
Item menuItems[5];
int  menuCount = 0;
int  menuPos   = 0;
int  confirmPos = 0;         // 0 = No, 1 = Yes
char toast[22]  = "";
uint32_t toastUntil = 0;
uint32_t lastInput  = 0;

// =====================================================================
//  Dial (rotary encoder) - read with interrupts so no clicks are missed
// =====================================================================

portMUX_TYPE encMux = portMUX_INITIALIZER_UNLOCKED;
volatile int32_t encSteps = 0;
volatile int8_t  encAcc   = 0;
volatile uint8_t encState = 3;

// Valid quadrature transitions: +1 one way, -1 the other, 0 = bounce/invalid
const int8_t ENC_TABLE[16] = { 0,-1, 1, 0,  1, 0, 0,-1,  -1, 0, 0, 1,  0, 1,-1, 0 };

void IRAM_ATTR encISR() {
  uint8_t s = (digitalRead(PIN_CLK) << 1) | digitalRead(PIN_DT);
  portENTER_CRITICAL_ISR(&encMux);
  encAcc += ENC_TABLE[(encState << 2) | s];
  encState = s;
  bool rest = (s == 3) || (DIAL_HALF_STEP && s == 0);   // dial sitting in a click
  if (rest) {
    if (encAcc >= 2)       encSteps = encSteps + 1;
    else if (encAcc <= -2) encSteps = encSteps - 1;
    encAcc = 0;
  }
  portEXIT_CRITICAL_ISR(&encMux);
}

// =====================================================================
//  Helpers
// =====================================================================

void showToast(const char* msg) {
  strncpy(toast, msg, sizeof(toast) - 1);
  toast[sizeof(toast) - 1] = 0;
  toastUntil = millis() + 1200;
  dirty = true;
}

#ifdef COMPACT
bool lockWired = false;
bool locked    = false;
bool nfcFound  = false;
int  battMv    = 0;
int  testDial  = 0;
const char* testLast = "-";

void beep(int hz, int ms) { if (BEEPS) tone(PIN_BUZZER, hz, ms); }

// Follows both pulls when nothing is soldered to it, and then never locks
void findLock() {
  pinMode(PIN_LOCK, INPUT_PULLUP);
  delay(2);
  bool up = digitalRead(PIN_LOCK);
  pinMode(PIN_LOCK, INPUT_PULLDOWN);
  delay(2);
  bool down = digitalRead(PIN_LOCK);
  pinMode(PIN_LOCK, INPUT);
  lockWired = up == down;
}

bool readLock() { return lockWired && digitalRead(PIN_LOCK) == LOCKED_LEVEL; }

int readBattery() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(PIN_BATT);
  return sum / 16 * 2;
}

bool i2cThere(uint8_t address) {
  for (int i = 0; i < 3; i++) {
    Wire.beginTransmission(address);
    if (Wire.endTransmission() == 0) return true;
    delay(5);
  }
  return false;
}

// One in fifty or so transfers to the tag fails or misreads, so each gets a few goes
const int TAG_TRIES = 8;
uint32_t tagRetries = 0;

bool readTag(int at, uint8_t* out, int n) {
  for (int i = 0; i < TAG_TRIES; i++) {
    Wire.beginTransmission(0x53);
    Wire.write((uint8_t)(at >> 8));
    Wire.write((uint8_t)at);
    if (Wire.endTransmission() == 0 && Wire.requestFrom(0x53, n) == n) {
      for (int b = 0; b < n; b++) out[b] = Wire.read();
      return true;
    }
    tagRetries++;
    delay(5);
  }
  return false;
}

bool writeTag(int at, const uint8_t* from, int n) {
  for (int i = 0; i < TAG_TRIES; i++) {
    Wire.beginTransmission(0x53);
    Wire.write((uint8_t)(at >> 8));
    Wire.write((uint8_t)at);
    Wire.write(from, n);
    bool sent = Wire.endTransmission() == 0;
    delay(n / 4 * 5 + 2);                                // its write time
    if (sent) return true;
    tagRetries++;
  }
  return false;
}

bool tagHas(int at, const uint8_t* want) {
  uint8_t had[16];
  for (int i = 0; i < 5; i++) {
    if (readTag(at, had, 16) && memcmp(had, want, 16) == 0) return true;
  }
  return false;
}

// A link as an NDEF message, only the blocks that changed, read back till it is right
bool putLink(const std::string& url) {
  size_t payload = url.size() + 1;
  bool brief = payload < 250;                            // one byte lengths, or the long ones
  std::string t("\xE1\x40\x7F\x00\x03", 5);             // 1016 bytes, then an NDEF message
  size_t message = payload + (brief ? 4 : 7);
  if (brief) t += (char)message;
  else { t += (char)0xFF; t += (char)(message >> 8); t += (char)message; }
  t += (char)(brief ? 0xD1 : 0xC1);
  t += (char)1;
  if (!brief) { t += (char)0; t += (char)0; t += (char)(payload >> 8); }
  t += (char)payload;
  t += 'U';
  t += (char)NFC_PREFIX;
  t += url;
  t += (char)0xFE;
  while (t.size() % 16) t += (char)0;
  if (t.size() > 1016) return false;

  const uint8_t* want = (const uint8_t*)t.data();
  for (int pass = 0; pass < 4; pass++) {
    std::string changed;
    for (size_t at = 0; at < t.size(); at += 16) {
      if (!tagHas(at, want + at)) changed += (char)(at / 16);
    }
    if (changed.empty()) return true;
    // empty while much of it changes, so a tap doesn't read half of each
    if (changed.size() > 2) {
      const uint8_t empty[8] = { 0xE1, 0x40, 0x7F, 0x00, 0x03, 0x00, 0xFE, 0x00 };
      if (!writeTag(0, empty, 8)) return false;
      if (changed[0] != 0) changed.insert(0, 1, (char)0);
    }
    for (int i = changed.size() - 1; i >= 0; i--) {      // the first last
      if (!writeTag(changed[i] * 16, want + changed[i] * 16, 16)) return false;
    }
  }
  return false;
}

int battPercent() {
  static const int curve[][2] = { { 3300, 0 }, { 3600, 10 }, { 3700, 25 }, { 3800, 50 }, { 3900, 67 }, { 4000, 81 }, { 4100, 93 }, { 4180, 100 } };
  if (battMv <= curve[0][0]) return 0;
  for (int i = 1; i < 8; i++) {
    if (battMv < curve[i][0]) return map(battMv, curve[i - 1][0], curve[i][0], curve[i - 1][1], curve[i][1]);
  }
  return 100;
}

void report() {
  Serial.printf("Dial %d%d%d, buttons %d%d%d (1 = up)\n", digitalRead(PIN_CLK), digitalRead(PIN_DT), digitalRead(PIN_SW),
    digitalRead(PIN_TICK), digitalRead(PIN_FLASH), digitalRead(PIN_FALL));
  Serial.printf("OLED %s, NFC %s, lock %s, battery %s %d mV\n",
    i2cThere(0x3C) ? "ok" : "missing", nfcFound ? "ok" : "missing",
    !lockWired ? "not wired" : locked ? "on" : "off", HAS_BATTERY ? "on" : "off", readBattery());
}

void tested(const char* what) {
  testLast = what;
  Serial.printf("%s, dial %d\n", what, testDial);
  beep(4000, 40);
}
#else
const bool locked = false;
void beep(int, int) {}
#endif

// A JSON value as text, e.g. 7 or "V3", to compare and keep
void keyText(JsonVariantConst v, char* out, size_t size) {
  out[0] = 0;
  if (!v.isNull()) serializeJson(v, out, size);
}

// Keeps the state through deep sleep, if it fits
void keepState() {
  size_t len = measureJson(doc);
  if (len < STATE_MAX) {
    serializeJson(doc, rtcState, STATE_MAX);
    rtcStateLen = len;
  } else {
    rtcStateLen = 0;
  }
}

// =====================================================================
//  Talking to the phone
// =====================================================================

// A line to the phone, in pieces as big as the link allows
void tell(const char* line) {
  if (!connected || !txChar) return;
  size_t len = strlen(line);
  size_t piece = 20;
  uint16_t mtu = server->getPeerMTU(connHandle);
  if (mtu > 23) piece = min((size_t)(mtu - 3), (size_t)180);
  std::string all = std::string(line) + "\n";
  for (size_t at = 0; at < all.size(); at += piece) {
    size_t n = min(piece, all.size() - at);
    txChar->setValue((const uint8_t*)all.data() + at, n);
    txChar->notify();
    delay(4);
  }
}

#ifdef COMPACT
bool local = false;          // a session kept here, with no phone
bool keepMark(JsonDocument& msg);
void setClock(uint32_t now);
void keepTemplate(JsonDocument& msg);
#endif

// Numbered and kept till the phone says it has it; sent now if linked
bool send(JsonDocument& msg) {
#ifdef COMPACT
  if (local) return keepMark(msg);
#endif
  if (strcmp(sentId, stateId) != 0) {
    strncpy(sentId, stateId, sizeof(sentId) - 1);
    sentCount = 0;
    sentN = 0;
  }
  if (sentCount >= SENT_MAX) { showToast("Phone needed"); return false; }
  msg["q"] = sentN;
  char line[SENT_LEN];
  size_t len = serializeJson(msg, line, sizeof(line));
  if (len == 0 || len >= sizeof(line) - 1) { showToast("Too long"); return false; }
  sentQ[sentCount] = sentN;
  strcpy(sentLine[sentCount], line);
  sentCount++;
  sentN++;
  if (linked) tell(line);
  return true;
}

// The phone has everything before ev
bool had(JsonDocument& ask) {
  char id[32];
  keyText(ask["id"], id, sizeof(id));
  if (strcmp(id, sentId) != 0 || !ask["ev"].is<uint32_t>()) return false;
  uint32_t ev = ask["ev"];
  uint8_t keep = 0;
  for (uint8_t i = 0; i < sentCount; i++) {
    if (sentQ[i] >= ev) {
      if (keep != i) { sentQ[keep] = sentQ[i]; strcpy(sentLine[keep], sentLine[i]); }
      keep++;
    }
  }
  sentCount = keep;
  return true;
}

void onHi(JsonDocument& msg) {
  linked = true;
#ifdef COMPACT
  if (msg["now"].is<uint32_t>()) setClock(msg["now"]);
#endif
  if (had(msg)) {
    for (uint8_t i = 0; i < sentCount; i++) tell(sentLine[i]);
  }
  tell("{\"t\":\"hello\"}");
  dirty = true;
}

void onState(JsonDocument& msg) {
#ifdef COMPACT
  keepTemplate(msg);
  if (local) return;         // asked for again once it is finished
#endif
  char id[32];
  keyText(msg["id"], id, sizeof(id));
  const char* s = msg["s"] | "idle";
  // a new session, or none, starts clean: nothing to undo, from the first grade and route
  if (!haveState || strcmp(id, stateId) != 0 || strcmp(s, "idle") == 0) {
    mineCount = 0;
    for (int i = 0; i < LADDER_MAX; i++) pick[i] = 0;
    pickPanel = 0;
  }
  had(msg);
  doc = msg;
  strcpy(stateId, id);
  haveState = true;
  keepState();
  // a finished session closes the menu
  if (strcmp(s, "running") != 0 && screen == CONFIRM_FINISH) screen = MAIN;
  dirty = true;
}

void handleLine(const std::string& line) {
  JsonDocument msg;
  if (deserializeJson(msg, line)) return;
  const char* t = msg["t"] | "";
  if (strcmp(t, "hi") == 0) onHi(msg);
  else if (strcmp(t, "state") == 0) onState(msg);
}

// Whole lines from what the BLE task has put by
void pollRx() {
  std::string got;
  xSemaphoreTake(rxLock, portMAX_DELAY);
  got.swap(rxPending);
  xSemaphoreGive(rxLock);
  if (got.empty()) return;
  static std::string heard;
  heard += got;
  size_t nl;
  while ((nl = heard.find('\n')) != std::string::npos) {
    std::string line = heard.substr(0, nl);
    heard.erase(0, nl + 1);
    handleLine(line);
  }
  if (heard.size() > 8192) heard.clear();   // a line that never ended
}

// =====================================================================
//  BLE callbacks
// =====================================================================

class ServerCB : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s, NimBLEConnInfo& info) override {
    connHandle = info.getConnHandle();
    connected = true;
    dirty = true;
  }
  void onDisconnect(NimBLEServer* s, NimBLEConnInfo& info, int reason) override {
    connected = false;
    dirty = true;
    NimBLEDevice::startAdvertising();
  }
};

class RxCB : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c, NimBLEConnInfo& info) override {
    std::string v = c->getValue();
    xSemaphoreTake(rxLock, portMAX_DELAY);
    rxPending += v;
    xSemaphoreGive(rxLock);
  }
};

// =====================================================================
//  The state: ladders and panels
// =====================================================================

const char* mode()  { return doc["m"] | "ladder"; }
const char* stage() { return doc["s"] | "idle"; }

bool onMain() {
  if (!haveState) return false;
  const char* s = stage();
  return strcmp(s, "running") == 0 || (strcmp(s, "paused") == 0 && strcmp(mode(), "ladder") != 0);
}

bool isLadder() { return onMain() && strcmp(mode(), "ladder") == 0 && doc["L"].size() > 0; }
bool isPanel()  { return onMain() && strcmp(mode(), "panel") == 0 && doc["P"].size() > 0; }

int ladderIndex() {
  JsonArray L = doc["L"];
  const char* l = doc["l"] | "";
  for (size_t i = 0; i < L.size(); i++) {
    if (strcmp(L[i]["k"] | "", l) == 0) return min((int)i, LADDER_MAX - 1);
  }
  return 0;
}

JsonObject ladder() { return doc["L"][ladderIndex()]; }

int ladderTotal(JsonObject lad) {
  int sum = 0;
  for (JsonArray row : lad["r"].as<JsonArray>()) sum += row[2].as<int>();
  return sum;
}

// past the top while a harder grade is on its way from the phone
int rowAt() {
  int rows = ladder()["r"].size();
  return max(0, min((int)pick[ladderIndex()], rows - 1));
}

int otherLadderIndex() {
  return (ladderIndex() + 1) % doc["L"].size();
}

int routeCount() {
  int n = 0;
  for (JsonArray panel : doc["P"].as<JsonArray>()) n += panel.size();
  return n;
}

// the route at a place counted across all the panels
JsonArray routeAt(int at, int* panelOut = nullptr, int* indexOut = nullptr) {
  int p = 0;
  for (JsonArray panel : doc["P"].as<JsonArray>()) {
    if (at < (int)panel.size()) {
      if (panelOut) *panelOut = p;
      if (indexOut) *indexOut = at;
      return panel[at];
    }
    at -= panel.size();
    p++;
  }
  return JsonArray();
}

#ifdef COMPACT
// =====================================================================
//  A session with no phone: kept in flash, shared over NFC
// =====================================================================

struct App { const char* page; const char* name; };
const App APPS[] = { { "boulder", "Gym" }, { "trad", "Outside" }, { "gilford", "Gilford" }, { "dansloft", "Dans Loft" } };
const int APP_COUNT = 4;
const size_t MARKS_MAX = 880;       // what the tag has room for
#ifndef SHARE_EVERY_S
#define SHARE_EVERY_S 300           // how often it wakes to put the minutes since right
#endif
#define CHECK_EVERY_S (SHARE_EVERY_S * 2)   // and with nothing to share - see wokenByTimer()
RTC_DATA_ATTR uint8_t dialAsleep = 0;       // how the dial was left
const uint32_t SHARE_FOR_MIN = 2880;

int localApp = 0;
std::string marks;
char localId[8] = "";
int64_t startAt = 0, finishAt = 0;  // by this chip's clock, right or not
bool toShare = false;               // finished, and on the tag till the next
bool tagOk = false;
uint32_t tagTriedAt = 0;
int startList[APP_COUNT];
int startCount = 0;

bool clockSet(int64_t at) { return at > 1700000000; }

std::string templateKey(const char* page) { return std::string("t_") + page; }

// The session in flash, its times as lengths in case the clock goes with the power
void saveLocal() {
  Preferences prefs;
  prefs.begin("clicker");
  prefs.putUChar("lRun", local ? 1 : toShare ? 2 : 0);
  if (local || toShare) {
    prefs.putUChar("lApp", localApp);
    prefs.putString("lId", localId);
    prefs.putString("lMarks", marks.c_str());
    prefs.putLong64("lStart", startAt);
    prefs.putLong64("lFinish", finishAt);
    prefs.putLong64("lSeen", time(nullptr));
  }
  prefs.end();
}

void setClock(uint32_t now) {
  int64_t by = (int64_t)now - time(nullptr);
  timeval tv = { (time_t)now, 0 };
  settimeofday(&tv, nullptr);
  if (!local && (!toShare || clockSet(startAt))) return;   // a finished one's are already right
  startAt += by;
  if (toShare) finishAt += by;
  saveLocal();
  tagOk = false;
}

// The phone's ladders or panels, counts taken out, as each session starts
void keepTemplate(JsonDocument& msg) {
  static std::string kept;
  const char* page = msg["a"] | "";
  std::string id = msg["id"].as<std::string>();
  bool known = false;
  for (const App& app : APPS) known = known || strcmp(app.page, page) == 0;
  if (!known || strcmp(msg["s"] | "", "running") != 0 || id == kept) return;
  kept = id;
  JsonDocument t;
  t["m"] = msg["m"];
  if (msg["L"].is<JsonArray>()) { t["l"] = msg["l"]; t["L"] = msg["L"]; }
  if (msg["P"].is<JsonArray>()) { t["of"] = msg["of"]; t["P"] = msg["P"]; }
  for (JsonObject lad : t["L"].as<JsonArray>()) for (JsonArray row : lad["r"].as<JsonArray>()) row[2] = 0;
  for (JsonArray panel : t["P"].as<JsonArray>()) for (JsonArray route : panel) route[2] = 0;
  std::string text;
  serializeJson(t, text);
  if (text.size() > 3900) return;                        // as long as NVS keeps
  Preferences prefs;
  prefs.begin("clicker");
  std::string key = templateKey(page);
  if (prefs.getString(key.c_str(), "") != text.c_str()) prefs.putString(key.c_str(), text.c_str());
  prefs.end();
}

void addLadder(const char* key, const char* name, const char* grades) {
  JsonObject lad = doc["L"].add<JsonObject>();
  lad["k"] = key;
  lad["n"] = name;
  JsonArray rows = lad["r"].to<JsonArray>();
  std::string all = grades;
  for (size_t at = 0; at < all.size();) {
    size_t end = std::min(all.find(' ', at), all.size());
    std::string grade = all.substr(at, end - at);
    JsonArray row = rows.add<JsonArray>();
    row.add(grade);
    row.add(grade);
    row.add(0);
    at = end + 1;
  }
}

// as the phone last had it, or the gym's and trad's own grades
bool loadTemplate() {
  const char* page = APPS[localApp].page;
  Preferences prefs;
  prefs.begin("clicker");
  String text = prefs.getString(templateKey(page).c_str(), "");
  prefs.end();
  doc.clear();
  if (text.length() == 0 || deserializeJson(doc, text.c_str())) {
    doc.clear();
    doc["m"] = "ladder";
    if (localApp == 0) {
      doc["l"] = "boulder";
      addLadder("boulder", "Bouldering", "VB V0 V1 V2 V3 V4 V5 V6 V7 V8 V9 V10 V11 V12");
      addLadder("sport", "Sport", "4a 4b 4c 5a 5b 5c 6a 6b 6c 7a 7b 7c 8a 8b");
    } else if (localApp == 1) {
      doc["l"] = "trad";
      addLadder("trad", "Trad", "M D VD HVD S HS VS HVS E1 E2 E3 E4 E5 E6");
    } else return false;
  }
  doc["s"] = "running";
  doc["f"] = 1;
  doc["n"] = 0;
  strcpy(stateId, "local");
  haveState = true;
  return true;
}

// Back from flash: the counts from the marks
void replayMarks() {
  for (size_t at = 0; at < marks.size();) {
    size_t end = std::min(marks.find('-', at), marks.size());
    std::string key = marks.substr(at + 1, end - at - 1);
    if (marks[at] != 'f') {
      for (JsonObject lad : doc["L"].as<JsonArray>()) for (JsonArray row : lad["r"].as<JsonArray>())
        if (row[0].as<std::string>() == key) row[2] = row[2].as<int>() + 1;
      for (JsonArray panel : doc["P"].as<JsonArray>()) for (JsonArray route : panel)
        if (route[0].as<std::string>() == key) { route[2] = 1; doc["n"] = doc["n"].as<int>() + 1; }
    }
    at = end + 1;
  }
}

// the last fall, or the last send, of a climb
void dropMark(const std::string& key, bool fall) {
  size_t end = marks.size();
  while (end > 0) {
    size_t dash = marks.rfind('-', end - 1);
    size_t at = dash == std::string::npos ? 0 : dash + 1;
    if ((marks[at] == 'f') == fall && marks.substr(at + 1, end - at - 1) == key) {
      if (at > 0) marks.erase(at - 1, end - at + 1);
      else marks.erase(0, end + 1);
      return;
    }
    if (at == 0) return;
    end = at - 1;
  }
}

bool keepMark(JsonDocument& msg) {
  std::string t = msg["t"] | "";
  if (t == "tab") return true;
  if (t == "harder") { showToast("Top grade"); return false; }
  std::string key = (msg["g"].isNull() ? msg["r"] : msg["g"]).as<std::string>();
  std::string style = msg["s"] | "";
  bool off = t == "tick" && !msg["on"].as<int>();
  if (t == "undo" || off) dropMark(key, style == "fall");
  else {
    if (marks.size() + key.size() + 2 > MARKS_MAX) { showToast("Full"); return false; }
    if (t == "tick") dropMark(key, false);               // a route is sent once: a new style replaces it
    if (!marks.empty()) marks += '-';
    marks += t == "fall" ? 'f' : style == "flash" ? 'b' : 't';
    marks += key;
  }
  saveLocal();
  return true;
}

void cleanSlate() {
  mineCount = 0;
  for (int i = 0; i < LADDER_MAX; i++) pick[i] = 0;
  pickPanel = 0;
}

void startLocal(int app) {
  localApp = app;
  if (!loadTemplate()) return;
  cleanSlate();
  marks.clear();
  snprintf(localId, sizeof(localId), "%06x", (unsigned)(esp_random() & 0xFFFFFF));
  startAt = time(nullptr);
  finishAt = 0;
  local = true;
  toShare = false;
  tagOk = false;
  screen = MAIN;
  saveLocal();
}

void finishLocal() {
  finishAt = time(nullptr);
  local = false;
  toShare = !marks.empty();
  tagOk = false;
  tagTriedAt = 0;
  cleanSlate();
  doc.clear();
  haveState = false;
  stateId[0] = 0;
  rtcStateLen = 0;
  saveLocal();
  if (!toShare) showToast("Nothing logged");
  if (linked) tell("{\"t\":\"hello\"}");               // for the phone's own state
}

uint32_t minutesSince() { return std::max<int64_t>(0, (time(nullptr) - finishAt) / 60); }

std::string shareLink() {
  char times[48];
  bool known = clockSet(startAt);
  // five figures, so only their own block changes
  snprintf(times, sizeof(times), "%s.%lld.%lld.%05u.", localId, known ? (long long)startAt : 0LL,
    (long long)std::max<int64_t>(0, (finishAt - startAt + 30) / 60), known ? 0u : (unsigned)std::min<uint32_t>(minutesSince(), 99999));
  return std::string("multi-pitch.com/training/") + APPS[localApp].page + "/#clicker=" + times + marks;
}

// The tag as it should be: the session to share, or the apps' address, which is written
// once so that one put there by phone stays
void writeNfc() {
  nfcFound = i2cThere(0x53);
  if (!nfcFound) return;
  Preferences prefs;
  prefs.begin("clicker");
  String on = prefs.getString("nfc", "");
  if (toShare) {
    tagOk = putLink(shareLink());
    if (tagOk && on != "session") prefs.putString("nfc", "session");
  } else if (on != NFC_URL) {
    tagOk = putLink(NFC_URL);
    if (tagOk) prefs.putString("nfc", NFC_URL);
  } else tagOk = true;
  prefs.end();
}

void pollTag() {
  static uint32_t minute = 0;
  if (toShare && !clockSet(startAt) && minutesSince() != minute) {
    minute = minutesSince();
    tagOk = false;
    tagTriedAt = 0;
    if (minute % 10 == 0) saveLocal();
  }
  if (tagOk || (tagTriedAt != 0 && millis() - tagTriedAt < 3000)) return;
  tagTriedAt = millis();
  writeNfc();
  dirty = true;
}

void loadLocal() {
  Preferences prefs;
  prefs.begin("clicker");
  uint8_t run = prefs.getUChar("lRun", 0);
  if (run == 0) { prefs.end(); return; }
  localApp = std::min<int>(prefs.getUChar("lApp", 0), APP_COUNT - 1);
  marks = prefs.getString("lMarks", "").c_str();
  strncpy(localId, prefs.getString("lId", "").c_str(), sizeof(localId) - 1);
  startAt = prefs.getLong64("lStart", 0);
  finishAt = prefs.getLong64("lFinish", 0);
  int64_t seen = prefs.getLong64("lSeen", 0);
  prefs.end();
  // the power went and the clock with it: on from where it was last saved
  int64_t now = time(nullptr);
  bool dated = run == 2 && clockSet(startAt);   // finished with its times right: they stay so
  if (now < seen && !dated) {
    startAt += now - seen;
    finishAt += now - seen;
  }
  toShare = run == 2;
  local = run == 1 && loadTemplate();
  if (local) replayMarks();
  if (now < seen) saveLocal();
}

void openStart() {
  Preferences prefs;
  prefs.begin("clicker");
  startCount = 0;
  for (int i = 0; i < APP_COUNT; i++) {
    if (i < 2 || prefs.isKey(templateKey(APPS[i].page).c_str())) startList[startCount++] = i;
  }
  prefs.end();
  menuPos = 0;
  screen = START;
}

void sleepNow();

uint8_t dialRest() { return digitalRead(PIN_CLK) << 1 | digitalRead(PIN_DT); }

// Awake for a moment only to put the minutes since right, the screen left off. Starts up
// properly if the dial has moved or been pressed, or it is plugged into a computer: there
// is no reset to reach in the case, should a turn ever fail to wake it
void wokenByTimer() {
  Wire.begin(PIN_SDA, PIN_SCL, I2C_HZ);
  pinMode(PIN_SW, INPUT_PULLUP);
#ifdef WAKE_ON_TURN
  rtc_gpio_hold_dis((gpio_num_t)PIN_CLK);
  rtc_gpio_deinit((gpio_num_t)PIN_CLK);
#endif
  pinMode(PIN_CLK, INPUT_PULLUP);
  pinMode(PIN_DT, INPUT_PULLUP);
  delay(2);
  bool moved = dialRest() != dialAsleep || digitalRead(PIN_SW) == LOW;
  loadLocal();
  if (toShare) writeNfc();
  for (int i = 0; i < 60 && !moved; i++) {
    moved = Serial.isPlugged();
    delay(10);
  }
  if (!moved) sleepNow();
}
#endif

// =====================================================================
//  Drawing
// =====================================================================

void drawHeader(const char* left) {
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  oled.print(millis() < toastUntil ? toast : left);
  // the link: filled once the app has said hi, a ring while only connected
  if (linked && connected)  oled.fillCircle(123, 3, 3, SSD1306_WHITE);
  else if (connected)       oled.drawCircle(123, 3, 3, SSD1306_WHITE);
  else { oled.drawLine(120, 0, 126, 6, SSD1306_WHITE); oled.drawLine(126, 0, 120, 6, SSD1306_WHITE); }
#ifdef COMPACT
  if (HAS_BATTERY) {
    oled.fillRect(99, 0, 18, 8, SSD1306_BLACK);
    oled.drawRect(101, 0, 13, 7, SSD1306_WHITE);
    oled.fillRect(114, 2, 2, 3, SSD1306_WHITE);
    oled.fillRect(102, 1, (battPercent() * 11 + 50) / 100, 5, SSD1306_WHITE);
  }
  if (locked) {
    int x = HAS_BATTERY ? 86 : 104;   // 11 x 12, all the room above the first row
    oled.fillRect(x - 2, 0, 15, 12, SSD1306_BLACK);
    oled.drawRoundRect(x + 1, 0, 9, 9, 4, SSD1306_WHITE);
    oled.drawRoundRect(x + 2, 1, 7, 8, 3, SSD1306_WHITE);
    oled.fillRoundRect(x, 5, 11, 7, 1, SSD1306_WHITE);
    oled.fillRect(x + 5, 7, 1, 3, SSD1306_BLACK);
  }
#endif
}

void centred(const char* text, int y, int size) {
  oled.setTextSize(size);
  int w = strlen(text) * 6 * size;
  oled.setCursor(max(0, (128 - w) / 2), y);
  oled.print(text);
}

void drawMessage(const char* a, const char* b, const char* c) {
  oled.setTextColor(SSD1306_WHITE);
  if (c) { centred(a, 18, 1); centred(b, 30, 1); centred(c, 42, 1); }
  else if (b) { centred(a, 22, 1); centred(b, 36, 1); }
  else centred(a, 28, 2);
}

// one row of a ladder as a line of small text, its count on the right
void drawSmallRow(JsonArray row, int y) {
  char label[19];
  strncpy(label, row[1] | "", sizeof(label) - 1);
  label[sizeof(label) - 1] = 0;
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(4, y);
  oled.print(label);
  int count = row[2] | 0;
  if (count > 0) {
    char c[6];
    snprintf(c, sizeof(c), "x%d", count);
    oled.setCursor(126 - strlen(c) * 6, y);
    oled.print(c);
  }
}

// "V2 Sky Blue": the grade large, the rest under it
void drawBigRow(JsonArray row, int top) {
  oled.fillRect(0, top, 128, 26, SSD1306_WHITE);
  oled.setTextColor(SSD1306_BLACK);
  const char* label = row[1] | "";
  const char* space = strchr(label, ' ');
  char grade[11];
  size_t glen = space ? min((size_t)(space - label), sizeof(grade) - 1) : min(strlen(label), sizeof(grade) - 1);
  memcpy(grade, label, glen);
  grade[glen] = 0;
  oled.setTextSize(2);
  oled.setCursor(4, space ? top + 2 : top + 5);
  oled.print(grade);
  int count = row[2] | 0;
  if (count > 0) {
    char c[6];
    snprintf(c, sizeof(c), "x%d", count);
    oled.setCursor(124 - strlen(c) * 12, space ? top + 2 : top + 5);
    oled.print(c);
  }
  if (space) {
    char rest[22];
    strncpy(rest, space + 1, sizeof(rest) - 1);
    rest[sizeof(rest) - 1] = 0;
    oled.setTextSize(1);
    oled.setCursor(4, top + 18);
    oled.print(rest);
  }
}

void drawLadder() {
  JsonObject lad = ladder();
  JsonArray rows = lad["r"];
  int i = rowAt();
  char head[22];
  snprintf(head, sizeof(head), "%.14s %d", lad["n"] | "", ladderTotal(lad));
  drawHeader(head);
  if (i > 0) drawSmallRow(rows[i - 1], 12);
  drawBigRow(rows[i], 22);
  if (i + 1 < (int)rows.size()) drawSmallRow(rows[i + 1], 52);
}

void drawTick(int x, int y, uint16_t colour) {
  oled.drawLine(x, y + 4, x + 3, y + 7, colour);
  oled.drawLine(x + 3, y + 7, x + 9, y + 1, colour);
  oled.drawLine(x, y + 5, x + 3, y + 8, colour);
  oled.drawLine(x + 3, y + 8, x + 9, y + 2, colour);
}

void drawPanel() {
  int total = routeCount();
  pickPanel = max(0, min((int)pickPanel, total - 1));
  int panel = 0, index = 0;
  routeAt(pickPanel, &panel, &index);
  char head[22];
  snprintf(head, sizeof(head), "Panel %d  %d/%d", panel + 1, doc["n"] | 0, doc["of"] | total);
  drawHeader(head);
  JsonArray routes = doc["P"][panel];
  for (size_t n = 0; n < routes.size() && n < 3; n++) {
    JsonArray route = routes[n];
    int y = 12 + n * 17;
    bool sel = (int)n == index;
    uint16_t fg = sel ? SSD1306_BLACK : SSD1306_WHITE;
    if (sel) oled.fillRect(0, y, 128, 16, SSD1306_WHITE);
    if (route[2].as<int>()) drawTick(3, y + 3, fg);
    const char* label = route[1] | "";
    const char* space = strchr(label, ' ');
    char grade[6];
    size_t glen = space ? min((size_t)(space - label), sizeof(grade) - 1) : min(strlen(label), sizeof(grade) - 1);
    memcpy(grade, label, glen);
    grade[glen] = 0;
    oled.setTextColor(fg);
    oled.setTextSize(2);
    oled.setCursor(18, y + 1);
    oled.print(grade);
    if (space) {
      oled.setTextSize(1);
      oled.setCursor(18 + glen * 12 + 4, y + 5);
      char rest[14];
      strncpy(rest, space + 1, sizeof(rest) - 1);
      rest[sizeof(rest) - 1] = 0;
      oled.print(rest);
    }
  }
}

#ifdef COMPACT
void drawIdle() {
  char head[12] = "Clicker";
  if (HAS_BATTERY) snprintf(head, sizeof(head), "%d%%", battPercent());
  drawHeader(head);
  if (toShare) drawMessage(tagOk ? "Session saved" : nfcFound ? "Saving..." : "No NFC", "Tap your phone", "Press for new");
  else drawMessage("Press to start", "or use your phone", nullptr);
}

void drawStart() {
  drawHeader("Start");
  oled.setTextSize(1);
  for (int i = 0; i < startCount; i++) {
    int y = 12 + i * 12;
    if (i == menuPos) oled.fillRect(0, y, 128, 12, SSD1306_WHITE);
    oled.setTextColor(i == menuPos ? SSD1306_BLACK : SSD1306_WHITE);
    oled.setCursor(6, y + 2);
    oled.print(APPS[startList[i]].name);
  }
}
#endif

void drawMain() {
#ifdef COMPACT
  if (!haveState || strcmp(stage(), "idle") == 0) { drawIdle(); return; }
#endif
  if (!haveState) {
    drawHeader("Clicker");
    drawMessage(connected ? "Connected" : "Not connected", nullptr, nullptr);
    return;
  }
  const char* s = stage();
  if (!onMain()) {
    drawHeader("Clicker");
    if (strcmp(s, "saving") == 0 || strcmp(s, "finished") == 0) drawMessage("Finished.", "Save it on", "your phone");
    else if (strcmp(s, "counting") == 0) drawMessage("Ready", nullptr, nullptr);
    else drawMessage("Start a session", "on your phone", nullptr);
  } else if (isLadder()) {
    drawLadder();
  } else if (isPanel()) {
    drawPanel();
  } else {
    drawHeader("Clicker");
    drawMessage("Use your phone", nullptr, nullptr);
  }
}

const char* itemName(Item item) {
  switch (item) {
    case I_BACK:   return "Back";
    case I_UNDO:   return "Undo last";
    case I_LADDER: return doc["L"][otherLadderIndex()]["n"] | "Other ladder";
    case I_FINISH: return "Finish session";
    case I_TEST:   return "Test";
    case I_POWER:  return "Power off";
  }
  return "";
}

void drawMenu() {
#ifdef COMPACT
  char head[12] = "Menu";
  if (HAS_BATTERY) snprintf(head, sizeof(head), "Menu  %d%%", battPercent());
  drawHeader(head);
#else
  drawHeader("Menu");
#endif
  int rowH = menuCount > 4 ? 10 : 12;
  for (int i = 0; i < menuCount; i++) {
    int y = 12 + i * rowH;
    bool sel = (i == menuPos);
    if (sel) oled.fillRect(0, y, 128, rowH, SSD1306_WHITE);
    oled.setTextSize(1);
    oled.setTextColor(sel ? SSD1306_BLACK : SSD1306_WHITE);
    oled.setCursor(6, y + (rowH - 8) / 2);
    char name[21];
    strncpy(name, itemName(menuItems[i]), sizeof(name) - 1);
    name[sizeof(name) - 1] = 0;
    oled.print(name);
  }
}

void drawConfirm() {
  drawHeader(screen == CONFIRM_FINISH ? "Finish?" : "Replace last?");
  const char* opts[2] = { "No", "Yes" };
  for (int i = 0; i < 2; i++) {
    int x = 14 + i * 58;
    bool sel = (i == confirmPos);
    if (sel) oled.fillRect(x, 30, 42, 16, SSD1306_WHITE);
    else     oled.drawRect(x, 30, 42, 16, SSD1306_WHITE);
    oled.setTextSize(1);
    oled.setTextColor(sel ? SSD1306_BLACK : SSD1306_WHITE);
    oled.setCursor(x + 21 - strlen(opts[i]) * 3, 34);
    oled.print(opts[i]);
  }
}

#ifdef COMPACT
void drawTest() {
  drawHeader("Test");
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 14);
  oled.printf("Dial  %d\n", testDial);
  oled.printf("Last  %s\n", testLast);
  oled.printf("Lock  %s\n", !lockWired ? "not wired" : locked ? "on" : "off");
  oled.printf("NFC   %s\n", nfcFound ? "ok" : "missing");
  if (HAS_BATTERY) oled.printf("Batt  %d.%02d V  %d%%\n", battMv / 1000, battMv % 1000 / 10, battPercent());
  else             oled.print("Batt  none");
}
#endif

void draw() {
  oled.clearDisplay();
  if (screen == MAIN)      drawMain();
  else if (screen == MENU) drawMenu();
#ifdef COMPACT
  else if (screen == TEST) drawTest();
  else if (screen == START) drawStart();
#endif
  else                     drawConfirm();
  oled.display();
}

// =====================================================================
//  Power off (deep sleep) - a dial press wakes it (a turn on the C6)
// =====================================================================

void sleepNow();

void powerOff(const char* why = "Bye") {
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  centred(why, 24, 2);
  oled.display();
  delay(700);
  oled.ssd1306_command(SSD1306_DISPLAYOFF);
#ifdef COMPACT
  if (local || toShare) saveLocal();
  if (toShare) writeNfc();
#endif

  // Wait for the dial to be released, or the same press would wake it again
  while (digitalRead(PIN_SW) == LOW) delay(10);
  delay(50);
  sleepNow();
}

void sleepNow() {
#ifdef COMPACT
  bool counting = toShare && !clockSet(startAt) && minutesSince() < SHARE_FOR_MIN;
  esp_sleep_enable_timer_wakeup((counting ? SHARE_EVERY_S : CHECK_EVERY_S) * 1000000ULL);
  dialAsleep = dialRest();
#endif
#ifdef WAKE_ON_TURN
  // the dial can rest with this contact open or closed, so wake as it changes
  gpio_num_t pin = (gpio_num_t)PIN_CLK;
  bool high = digitalRead(PIN_CLK);
  detachInterrupt(digitalPinToInterrupt(PIN_CLK));
  rtc_gpio_init(pin);
  rtc_gpio_set_direction(pin, RTC_GPIO_MODE_INPUT_ONLY);
  rtc_gpio_pulldown_dis(pin);
  rtc_gpio_pullup_en(pin);
  esp_sleep_pd_config(ESP_PD_DOMAIN_RTC_PERIPH, ESP_PD_OPTION_ON);   // keeps the pull-up
  esp_sleep_enable_ext1_wakeup_io(1ULL << pin, high ? ESP_EXT1_WAKEUP_ANY_LOW : ESP_EXT1_WAKEUP_ANY_HIGH);
#else
  gpio_pullup_en((gpio_num_t)PIN_SW);
  gpio_pulldown_dis((gpio_num_t)PIN_SW);
  esp_deep_sleep_enable_gpio_wakeup(1ULL << PIN_SW, ESP_GPIO_WAKEUP_GPIO_LOW);
#endif
  esp_deep_sleep_start();
}

// =====================================================================
//  Actions, as the watch's
// =====================================================================

// the phone is tracking falls and ascent styles
bool tracking() { return (doc["f"] | 0) == 1; }

void remember(JsonArray row, uint8_t flags = 0) {
  if (mineCount >= MINE_MAX) {   // forget the oldest
    memmove(mineLadder, mineLadder + 1, MINE_MAX - 1);
    memmove(mineKey, mineKey + 1, (MINE_MAX - 1) * KEY_LEN);
    mineCount--;
  }
  mineLadder[mineCount] = ladderIndex() | flags;
  keyText(row[0], mineKey[mineCount], KEY_LEN);
  mineCount++;
}

void tickLadderRow(bool flash = false) {
  JsonObject lad = ladder();
  JsonArray row = lad["r"][rowAt()];
  JsonDocument msg;
  msg["t"] = "add";
  msg["g"] = row[0];
  if (flash) msg["s"] = "flash";
  if (!send(msg)) return;
  row[2] = row[2].as<int>() + 1;
  remember(row);
  keepState();
  char t[22];
  snprintf(t, sizeof(t), "%s %.18s", flash ? "Flash" : "+1", row[1] | "");
  showToast(t);
  beep(4000, flash ? 120 : 40);
}

void undoLast() {
  if (mineCount == 0) { showToast("Nothing to undo"); return; }
  mineCount--;
  bool fall = mineLadder[mineCount] & MINE_FALL;
  JsonArray rows = doc["L"][mineLadder[mineCount] & ~MINE_FALL]["r"];
  for (JsonArray row : rows) {
    char k[KEY_LEN];
    keyText(row[0], k, sizeof(k));
    if (strcmp(k, mineKey[mineCount]) == 0 && (fall || row[2].as<int>() > 0)) {
      JsonDocument msg;
      msg["t"] = "undo";
      msg["g"] = row[0];
      if (fall) msg["s"] = "fall";
      if (send(msg)) {
        if (!fall) row[2] = row[2].as<int>() - 1;
        keepState();
        showToast("Undone");
      }
      return;
    }
  }
}

void switchLadder() {
  JsonObject other = doc["L"][otherLadderIndex()];
  JsonDocument msg;
  msg["t"] = "tab";
  msg["l"] = other["k"];
  if (!send(msg)) return;
  doc["l"] = other["k"].as<const char*>();
  keepState();
}

void moveLadder(int dir) {
  int li = ladderIndex();
  int rows = ladder()["r"].size();
  int i = rowAt() + dir;
  if (i < 0) return;
  if (i >= rows) {
    // up past the top asks the phone for a harder grade, once
    if (pick[li] < rows) {
      JsonDocument msg;
      msg["t"] = "harder";
      msg["l"] = ladder()["k"];
      send(msg);
    }
    pick[li] = rows;
    return;
  }
  pick[li] = i;
}

void tickRoute() {
  JsonArray route = routeAt(pickPanel);
  if (route.isNull()) return;
  int on = route[2].as<int>() ? 0 : 1;
  JsonDocument msg;
  msg["t"] = "tick";
  msg["r"] = route[0];
  msg["on"] = on;
  if (!send(msg)) return;
  route[2] = on;
  doc["n"] = (doc["n"] | 0) + (on ? 1 : -1);
  keepState();
  char t[22];
  snprintf(t, sizeof(t), "%s %.15s", on ? "Ticked" : "Untick", route[1] | "");
  showToast(t);
  beep(on ? 4000 : 2000, 40);
}

#ifdef COMPACT
void markFlash() {
  if (isLadder()) { tickLadderRow(tracking()); return; }
  if (!isPanel()) return;
  JsonArray route = routeAt(pickPanel);
  if (route.isNull()) return;
  bool was = route[2].as<int>();
  if (!tracking()) {
    if (was) showToast("Already ticked");
    else tickRoute();
    return;
  }
  JsonDocument msg;
  msg["t"] = "tick";
  msg["r"] = route[0];
  msg["on"] = 1;
  msg["s"] = "flash";
  if (!send(msg)) return;
  route[2] = 1;
  if (!was) doc["n"] = (doc["n"] | 0) + 1;
  keepState();
  showToast("Flash");
  beep(4000, 120);
}

void markFall() {
  if (!isLadder() && !isPanel()) return;
  if (!tracking()) { showToast("Falls not tracked"); beep(1000, 150); return; }
  JsonDocument msg;
  msg["t"] = "fall";
  if (isLadder()) {
    JsonArray row = ladder()["r"][rowAt()];
    msg["g"] = row[0];
    if (!send(msg)) return;
    remember(row, MINE_FALL);
  } else {
    JsonArray route = routeAt(pickPanel);
    if (route.isNull()) return;
    msg["r"] = route[0];
    if (!send(msg)) return;
  }
  showToast("Fall");
  beep(2000, 80);
}
#endif

void finishSession() {
#ifdef COMPACT
  if (local) { finishLocal(); return; }
#endif
  JsonDocument msg;
  msg["t"] = "finish";
  if (!send(msg)) return;
  doc["s"] = "saving";
  mineCount = 0;
  keepState();
}

void openMenu() {
  menuCount = 0;
  menuItems[menuCount++] = I_BACK;
  if (isLadder()) {
    if (mineCount > 0) menuItems[menuCount++] = I_UNDO;
    if (doc["L"].size() > 1) menuItems[menuCount++] = I_LADDER;
  }
  if (onMain() && strcmp(stage(), "running") == 0) menuItems[menuCount++] = I_FINISH;
#ifdef COMPACT
  if (!onMain()) menuItems[menuCount++] = I_TEST;
#endif
  menuItems[menuCount++] = I_POWER;
  menuPos = 0;
  screen = MENU;
}

// =====================================================================
//  Input
// =====================================================================

void onStep(int dir) {
  if (screen == MAIN) {
    if (isLadder()) moveLadder(dir);
    else if (isPanel()) pickPanel = max(0, min((int)pickPanel + dir, routeCount() - 1));
  } else if (screen == MENU) {
    menuPos = (menuPos + dir + menuCount) % menuCount;
#ifdef COMPACT
  } else if (screen == START) {
    menuPos = (menuPos + dir + startCount) % startCount;
  } else if (screen == TEST) {
    testDial += dir;
    tested(dir > 0 ? "Dial right" : "Dial left");
#endif
  } else {
    confirmPos = 1 - confirmPos;
  }
}

void onShortPress() {
  if (screen == MAIN) {
    if (isLadder()) tickLadderRow();
    else if (isPanel()) tickRoute();
#ifdef COMPACT
    else if (!onMain()) openStart();
#endif
  } else if (screen == MENU) {
    Item item = menuItems[menuPos];
    screen = MAIN;
    switch (item) {
      case I_BACK:   break;
      case I_UNDO:   undoLast(); break;
      case I_LADDER: switchLadder(); break;
      case I_FINISH: screen = CONFIRM_FINISH; confirmPos = 0; break;
      case I_POWER:  powerOff(); break;
      case I_TEST:
#ifdef COMPACT
        screen = TEST; testDial = 0; testLast = "-"; report();
#endif
        break;
    }
#ifdef COMPACT
  } else if (screen == TEST) {
    tested("Dial push");
  } else if (screen == START) {
    if (toShare) { screen = CONFIRM_REPLACE; confirmPos = 0; }
    else startLocal(startList[menuPos]);
  } else if (screen == CONFIRM_REPLACE) {
    screen = MAIN;
    if (confirmPos == 1) startLocal(startList[menuPos]);
#endif
  } else {
    if (confirmPos == 1) finishSession();
    screen = MAIN;
  }
}

void onLongPress() {
  if (screen == MAIN) openMenu();
  else                screen = MAIN;
}

// Dial button: short press vs long press, with debounce
bool     btnDown     = false;   // debounced physical state
uint32_t btnChangeAt = 0;
uint32_t pressStart  = 0;
bool     pressActive = false;   // a press we are tracking
bool     longFired   = false;
bool     btnArmed    = false;   // ignores the press that woke the board

void pollButton() {
  bool raw = (digitalRead(PIN_SW) == LOW);
  if (raw != btnDown && millis() - btnChangeAt > 25) {
    btnDown = raw;
    btnChangeAt = millis();
    if (btnDown) {
      if (btnArmed) { pressActive = true; pressStart = millis(); longFired = false; }
    } else {
      if (pressActive && !longFired) onShortPress();
      pressActive = false;
      btnArmed = true;
    }
    lastInput = millis();
    dirty = true;
  }
  if (pressActive && !longFired && millis() - pressStart >= LONG_PRESS_MS) {
    longFired = true;
    onLongPress();
    dirty = true;
  }
}

#ifdef COMPACT
struct Button { uint8_t pin; const char* name; void (*act)(); bool down; uint32_t changeAt; };
Button buttons[] = {
  { PIN_TICK,  "Tick",  onShortPress, false, 0 },
  { PIN_FLASH, "Flash", markFlash,    false, 0 },
  { PIN_FALL,  "Fall",  markFall,     false, 0 },
};

void pollButtons() {
  for (Button& b : buttons) {
    bool raw = digitalRead(b.pin) == LOW;
    if (raw == b.down || millis() - b.changeAt <= 25) continue;
    b.down = raw;
    b.changeAt = millis();
    if (!raw) continue;
    dirty = true;
    if (locked) { showToast("Locked"); continue; }
    lastInput = millis();
    if (screen == TEST) tested(b.name);
    else if (screen == MAIN || b.act == onShortPress) b.act();
    else screen = MAIN;
  }
}

void pollLock() {
  static uint32_t since = 0;
  bool now = readLock();
  if (now == locked) { since = millis(); return; }
  if (millis() - since < 50) return;
  locked = now;
  if (screen != TEST) screen = MAIN;
  lastInput = millis();
  dirty = true;
}

// In the serial monitor, the inputs by letter: left, right, press, hold, flash, x a fall,
// z sleep, and t the time as if from a phone. Anything else reports.
void typed(char key) {
  lastInput = millis();
  dirty = true;
  switch (key) {
    case 'l': onStep(-1); break;
    case 'r': onStep(1); break;
    case 'p': onShortPress(); break;
    case 'h': onLongPress(); break;
    case 'f': markFlash(); break;
    case 'x': markFall(); break;
    case 'z': powerOff(); break;
    case 't': setClock(Serial.parseInt()); break;
    case '\r': case '\n': break;
    default:
      Serial.setTxTimeoutMs(200);      // all of it, this time
      report();
      Serial.printf("Screen %d, %s, up %lu s, woken by %d, clock %lld, start %lld, marks %s\n", screen, local ? "local" : toShare ? "to share" : "idle",
        millis() / 1000, esp_sleep_get_wakeup_cause(), (long long)time(nullptr), (long long)startAt, marks.c_str());
      if (nfcFound) {
        Serial.printf("%lu tag retries\nTag %s: ", tagRetries, tagOk ? "ok" : "not ok");
        for (int at = 0; at < 1008; at += 16) {
          uint8_t got[17] = {};
          if (!readTag(at, got, 16)) break;
          bool end = false;
          for (int i = 0; i < 16 && !end; i++) {
            if (got[i] >= 32 && got[i] < 127) Serial.print((char)got[i]);
            end = at + i > 6 && got[i] == 0xFE;
          }
          if (end) break;
        }
        Serial.println();
      }
      Serial.println("Done");
      Serial.setTxTimeoutMs(0);
  }
}

void pollBattery() {
  static uint32_t last = 0;
  static uint8_t low = 0;
  if (!HAS_BATTERY || (last != 0 && millis() - last < 10000)) return;
  last = millis();
  battMv = readBattery();
  low = battMv < BATT_EMPTY_MV && !Serial.isPlugged() ? low + 1 : 0;
  if (low >= 3) powerOff("Low batt");
}
#endif

// =====================================================================
//  Setup / loop
// =====================================================================

void setup() {
  Serial.begin(115200);
#ifdef COMPACT
  Serial.setTxTimeoutMs(0);      // never waits on a computer that isn't listening
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_TIMER) wokenByTimer();
  for (Button& b : buttons) pinMode(b.pin, INPUT_PULLUP);
  findLock();
  locked = readLock();
#endif
  rxLock = xSemaphoreCreateMutex();

#ifdef WAKE_ON_TURN
  rtc_gpio_hold_dis((gpio_num_t)PIN_CLK);
  rtc_gpio_deinit((gpio_num_t)PIN_CLK);
#endif
  pinMode(PIN_CLK, INPUT_PULLUP);
  pinMode(PIN_DT,  INPUT_PULLUP);
  pinMode(PIN_SW,  INPUT_PULLUP);

  btnDown  = (digitalRead(PIN_SW) == LOW);
  btnArmed = !btnDown;            // if woken by a press, wait for its release

  encState = (digitalRead(PIN_CLK) << 1) | digitalRead(PIN_DT);
  attachInterrupt(digitalPinToInterrupt(PIN_CLK), encISR, CHANGE);
  attachInterrupt(digitalPinToInterrupt(PIN_DT),  encISR, CHANGE);

  Wire.begin(PIN_SDA, PIN_SCL);
  if (!oled.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("OLED not found (check wiring / address 0x3C)");
  }
#ifdef COMPACT
  // knocked awake in a pocket
  if (locked && esp_sleep_get_wakeup_cause() == WAKE_CAUSE) powerOff("Locked");
  battMv = readBattery();
  nfcFound = i2cThere(0x53);
  report();
#endif

  // the state from before sleeping, so it can tick before the phone is back
  if (rtcStateLen > 0 && !deserializeJson(doc, rtcState, rtcStateLen)) {
    haveState = true;
    keyText(doc["id"], stateId, sizeof(stateId));
  }

#ifdef COMPACT
  loadLocal();
#endif

  NimBLEDevice::init(DEVICE_NAME);
  NimBLEDevice::setMTU(247);
  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCB());

  NimBLEService* svc = server->createService(NUS_SERVICE);
  txChar = svc->createCharacteristic(NUS_TX, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* rx = svc->createCharacteristic(
      NUS_RX, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  rx->setCallbacks(new RxCB());
  server->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->setName(DEVICE_NAME);
  adv->addServiceUUID(NUS_SERVICE);
  adv->enableScanResponse(true);
  adv->start();

  lastInput = millis();
  draw();
}

void loop() {
  static bool wasConnected = false;
  if (wasConnected && !connected) { linked = false; dirty = true; }
  wasConnected = connected;

  pollRx();

#ifdef COMPACT
  pollLock();
  pollBattery();
  pollTag();
  while (Serial.available()) typed(Serial.read());
#endif

  // Dial turns
  int32_t steps;
  portENTER_CRITICAL(&encMux);
  steps = encSteps;
  encSteps = 0;
  portEXIT_CRITICAL(&encMux);
  if (DIAL_REVERSE) steps = -steps;

  // Ignore turns while pressing (and just after), so a press can't nudge the choice
  bool ignoreTurns = locked || btnDown || (millis() - btnChangeAt < 150);
  if (steps != 0 && !ignoreTurns) {
    int dir = steps > 0 ? 1 : -1;
    for (int i = 0; i < abs(steps); i++) onStep(dir);
    lastInput = millis();
    dirty = true;
  }

  if (!locked) pollButton();
#ifdef COMPACT
  pollButtons();
  if (locked) { pressActive = false; btnArmed = false; btnDown = digitalRead(PIN_SW) == LOW; }
  else if (!btnDown) btnArmed = true;
#endif

  // Menu closes itself if left alone
  if (screen != MAIN && millis() - lastInput > (screen == TEST ? TEST_TIMEOUT_MS : MENU_TIMEOUT_MS)) {
    screen = MAIN;
    dirty = true;
  }

  // Auto power-off
#ifdef COMPACT
  if (Serial.isPlugged()) {}     // asleep, its USB port goes and it can't be flashed
  else
#endif
  if (AUTO_OFF_MIN > 0 && millis() - lastInput > (uint32_t)AUTO_OFF_MIN * 60000UL) {
    powerOff();
  }

  // Redraw now and then, to clear messages
  static uint32_t lastTick = 0;
  if (millis() - lastTick >= 500) { lastTick = millis(); dirty = true; }

  if (dirty) { dirty = false; draw(); }
  delay(2);
}
