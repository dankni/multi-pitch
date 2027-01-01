#include <Arduino.h>
/*
  Bluetooth Clicker for the multi-pitch.com training apps
  A XIAO ESP32C6, 0.96" SSD1306 OLED, bare EC11 dial, Fall/Flash/Tick buttons, lock switch, piezo,
  NFC board and battery. Wiring: hardware/climb-clicker-compact.html, pins below.

  On its own it opens on four apps: Gym, Outside, Tabata and General timer.
    Gym, Outside: turn = along the grades, press = tick. Tick, Flash and Fall mark the grade on show,
                  Tick and Fall together a dog (a rest on the rope; not on a boulder). Hold = menu. Kept in flash as it goes; finished, it is shared by NFC or Bluetooth.
    Tabata, General timer: set in the menu, press = start, pause and resume.
  Menu > Test, from the first screen, shows every input; hold the dial to leave it.
  Menu > ID, from the first screen: the end of its name over Bluetooth and WiFi, typed on the dial;
    the chip's own till then, or if left empty.
  Menu > Firmware update, from the first screen: WiFi (the saved network, or a scan, then WPS or a
    password typed on the dial), then www.multi-pitch.com/firmware/<board>.json; a newer version
    goes into the spare slot and is kept once it has run a few seconds. Releases: npm run release-clicker.

  It is shared as a link on the NFC board, which the Tracker app opens as a finished session:
      /training/tracker/#<app>=<id>.<start, epoch seconds or 0>.<minutes long>.<minutes since>.<marks>
      Gym, Outside: marks joined by -, each t (tick), b (flash), d (dog) or f (fall) and the app's key: tV3-fV3-bV4
      Tabata: w<work>-r<rest>-n<reps done>-l<seconds it ran>-g<grade>
    The start is 0 until a phone has given it the time ("now" in hi); till then the minutes since
    are kept up to date on the tag, asleep too.
    One too long for the tag goes a part at a time, the dial moving on to the next, each with
      p<part>-<parts>-<marks in all>. before its marks: the Tracker opens it once it has them all.
    The last 50 are kept, to pick from under Reopen session on the first screen.
    Over Bluetooth it goes to the Tracker app (website/training/tracker/) as {"t":"session"}, each time
    that connects. One under way goes too, as it stands, each time it changes: {"t":"session","live":1,...}.
    The app can list those kept, ask for one and remove one, but never change one.

  Protocol (BLE Nordic UART Service, one line of JSON each way, ending \n):
    Phone -> clicker:
      {"t":"hi","now":<epoch seconds>,"key":<16 hex>}        after connecting; the key is the phone's own
      {"t":"pair","code":"1234","key":..,"now":..}           a phone it doesn't know, with the code on the screen.
                                                             Till then everything but hi and pair is ignored
      {"t":"got","id":<the clicker's session>,"ok":1}        1 once saved to a log there, 0 if only shown
      {"t":"got","id":..,"v":<n>,"ok":1}                     has that version of the one under way
      {"t":"get","id":..}                                    one of those kept, sent back with "past":1
      {"t":"remove","id":..}                                 takes one off the clicker; the list comes back
    Clicker -> phone:
      {"t":"hello"}                      knows the phone
      {"t":"pair"}                       doesn't: the code is up. "wrong":1 after a wrong one, with a new code up
      {"t":"session","a":"boulder","c":"<id>.<start>...<marks>"}
      {"t":"session","live":1,"v":<n>,"a":"boulder","c":...}
      {"t":"list","s":[{"a":"boulder","c":"<id>.<start>.<minutes>.<since>.","n":<sends>,"f":<falls>}],
       "used":<bytes>,"room":<bytes>,"max":50}
                                         those kept, latest first, on connecting and as they change;
                                         a tabata's c has its marks too; used and room are the log's,
                                         max the most sessions it keeps
      {"t":"doing","a":"boulder"}        what is open: boulder, trad, tabata, timer or "" for none
*/

#include <NimBLEDevice.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Preferences.h>
#include <sys/time.h>
#include <string>
#include <vector>
#include <algorithm>
#include <iterator>
#include "esp_sleep.h"
#include "esp_partition.h"
#include "nvs_flash.h"
#include "driver/gpio.h"
#include "driver/rtc_io.h"
#include <WiFi.h>
#include "esp_wps.h"
#include "esp_http_client.h"
#include "esp_crt_bundle.h"
#include "esp_ota_ops.h"
#include "mbedtls/sha256.h"
#include "grades.h"
// ---------- Pins ----------
#define PIN_BUZZER D0
#define PIN_BATT   D1     // half the battery's volts
#define PIN_CLK    D2
#define PIN_SW     D3
#define PIN_SDA    D4
#define PIN_SCL    D5
#define PIN_FALL   D6
#define PIN_DT     D7
#define PIN_LOCK   D8
#define PIN_FLASH  D9
#define PIN_TICK   D10
#define WAKE_CAUSE ESP_SLEEP_WAKEUP_EXT1     // only D0-D2 can wake it, so a turn of the dial does

// ---------- Settings ----------
#define NAME_PREFIX      "climb-tracker-"   // then its ID, over Bluetooth and WiFi: the app looks for this
#define ID_MAX           12           // all a Bluetooth scan response has room for, near enough
#define FW_VERSION       "1.9"        // bump for each release: npm run release-clicker reads it
#define DIAL_REVERSE     1
#define DIAL_HALF_STEP   0            // set to 1 if it takes two clicks to move one step
#define LONG_PRESS_MS    700          // hold this long to open the menu
#define DOG_MS           250          // Tick or Fall waits this long, or till let go, for the other
#define AUTO_OFF_MIN     10           // minutes without use before sleeping (0 = never)
#define MENU_TIMEOUT_MS  20000        // menus close themselves after this long
#define TEST_TIMEOUT_MS  300000
#define COUNT_IN_S       5
#define WAKE_TURN_MS     800          // turns this soon after waking are the wake, not a choice
#define BEEPS            1            // 0 = silent
#define LOCKED_LEVEL     LOW          // HIGH if it locks at the wrong end of the switch
#define BATT_EMPTY_MV    3300         // sleeps below this
#define CHARGE_STEP_MV   20           // a rise this big is a charger, a fall its going
#define BATT_CAL         1.000        // set once: a meter's volts / the Test screen's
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

#define LADDER_MAX 3        // the climbing types
#define OWN_MAX    999      // marks in a session
#define TAG_MAX    880      // characters of them the tag has room for: a longer one goes in parts
#define PAST_MAX   50       // finished sessions kept

enum Style { TICK, FLASH, FALL, DOG };       // kept in flash, so only ever added to
const char* const STYLE_NAMES[] = { "Tick", "Flash", "Fall", "Dog" };
const char STYLE_KEYS[] = "tbfd";            // as shared
#define UNDONE 0x80         // on a mark's style

struct Mark {
  int32_t at;               // by this chip's clock
  uint8_t ladder, style, system, row;
};
static_assert(sizeof(Mark) == 8);       // as in flash, so not to be added to

RTC_DATA_ATTR int16_t  pick[LADDER_MAX];           // the row on show, by ladder
RTC_DATA_ATTR uint8_t  dialAsleep = 0;             // how the dial was left
RTC_DATA_ATTR uint8_t  tagPart = 0;                // of a session too long for the tag, the part on it

// ---------- Shared with BLE callbacks ----------
volatile bool connected = false;
volatile bool dirty     = true;
volatile uint16_t connHandle = 0;
volatile bool bleQuiet = false;   // not advertising while WiFi is on for an update
SemaphoreHandle_t rxLock;
std::string rxPending;      // written by the BLE task, read in loop()
bool newPhone = false;      // connected since loop() last looked
bool linked = false;        // a paired phone's app has said hi, not just anything connected

// ---------- A session kept here ----------
enum AppId { GYM, OUTSIDE, TABATA, TIMER, NO_APP };
struct App { const char* page; const char* name; };
const App APPS[] = { { "boulder", "Gym" }, { "trad", "Outside" }, { "tabata", "Tabata" }, { "", "General timer" } };
const int APP_COUNT = 4;

bool local = false;                 // a climbing session running here
int  localApp = GYM;
std::vector<Mark> marks;
char localId[8] = "";
int64_t startAt = 0, finishAt = 0;  // by this chip's clock, right or not
bool reopened = false;              // the one running was finished before
int64_t gap = 0;                    // and since then till it was re-opened, which its length leaves out
int64_t lastAt = 0;                 // the last climb or finish of any session, 0 for none
bool toShare = false;               // finished, and on the tag till the next
bool shared  = false;               // saved on a phone
std::string sharePage, shareMarks;
bool tagOk = false;
uint32_t tagTriedAt = 0;

// ---------- UI state ----------
enum Screen { MAIN, MENU, KINDS, SYSTEMS, HISTORY, ASK, TEST, RESUME, STATS, UPDATE, PAST, NAMING };
Screen screen = MAIN;

enum Item { I_KIND, I_SYSTEM, I_UNDO, I_FINISH, I_DISCARD, I_WORK, I_REST, I_REPS, I_GRADES, I_GRADE, I_TIME, I_TEST, I_ID, I_UPDATE, I_MUTE, I_POWER, I_CLOSE };
std::vector<Item> menuItems;
int  menuPos  = 0;           // in whichever list is up
bool changing = false;       // the dial is on the menu item's value
int  homePos  = 0;
bool homeOpen = false;       // over the last session's screen

enum Question { Q_FINISH, Q_DISCARD, Q_REPLACE, Q_CLEAR };
Question question = Q_FINISH;
int  confirmPos = 0;         // 0 = No, 1 = Yes
int  pendingApp = GYM;

char toast[22] = "";
uint32_t toastUntil = 0;
uint32_t lastInput  = 0;
std::string lastDone;        // "V2 Flash", across the foot of the grades
int32_t  lastDoneAt = 0;
uint32_t lastDoneLit = 0;
#define MARK_ANIM_MS 500
int markAnim = 0;            // the Style marked
uint32_t markAnimAt = 0;     // 0 for none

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

bool lockWired = false;
bool locked    = false;
bool nfcFound  = false;
RTC_DATA_ATTR int battMv    = 0;   // smoothed, kept through sleep
RTC_DATA_ATTR int battShown = -1;  // the percent on show, which only falls on battery
bool charging  = false;
int  testDial  = 0;
const char* testLast = "-";

// queued by the core, so a run of them plays in turn; 0 Hz is a gap
bool muted = false;          // from the menu
bool hushed = false;         // over USB, till it restarts
void beep(int hz, int ms) { if (BEEPS && !muted && !hushed) tone(PIN_BUZZER, hz, ms); }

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
  analogReadMilliVolts(PIN_BATT);                    // the first after idle reads wrong
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(PIN_BATT);
  return sum / 16.0f * 2 * BATT_CAL;                 // x2 for the divider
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

// a LiPo at rest
int percentAt(int mv) {
  static const int curve[][2] = { { 3500, 0 }, { 3600, 5 }, { 3700, 15 }, { 3750, 25 }, { 3800, 45 }, { 3870, 60 }, { 3950, 80 }, { 4050, 92 }, { 4200, 100 } };
  if (mv <= curve[0][0]) return 0;
  for (int i = 1; i < 9; i++) {
    if (mv < curve[i][0]) return map(mv, curve[i - 1][0], curve[i][0], curve[i - 1][1], curve[i][1]);
  }
  return 100;
}

int battPercent() { return battShown < 0 ? percentAt(battMv) : battShown; }

void showBattery() {
  int p = percentAt(battMv);
  if (battShown < 0 || charging || p < battShown) battShown = p;
}

// At rest, before the radio and screen draw on it. A rise while asleep was a charger.
void wakeBattery() {
  int read = readBattery();
  if (battMv == 0 || read > battMv + CHARGE_STEP_MV) { battMv = read; battShown = -1; }
  else battMv = (battMv * 7 + read * 3) / 10;
  showBattery();
}

void report() {
  Serial.printf("Dial %d%d%d, buttons %d%d%d (1 = up)\n", digitalRead(PIN_CLK), digitalRead(PIN_DT), digitalRead(PIN_SW),
    digitalRead(PIN_TICK), digitalRead(PIN_FLASH), digitalRead(PIN_FALL));
  Serial.printf("OLED %s, NFC %s, lock %s, battery %s %d mV\n",
    i2cThere(0x3C) ? "ok" : "missing", nfcFound ? "ok" : "missing",
    !lockWired ? "not wired" : locked ? "on" : "off", charging ? "charging" : "on", readBattery());
}

void tested(const char* what) {
  testLast = what;
  Serial.printf("%s, dial %d\n", what, testDial);
  beep(4000, 40);
}

// =====================================================================
//  Grades. Each is as shown, then = and the one the app keeps it as where
//  that differs; the app has V or Font boulders, French sport, British trad.
//  They are in grades.h, generated from the site's
// =====================================================================

enum KindId { BOULDER, SPORT, TRAD };
struct Kind { const char* name; const System* systems; int count; };

const Kind KINDS_OF[] = { { "Bouldering", BOULDER_SYSTEMS, std::size(BOULDER_SYSTEMS) }, { "Sport", SPORT_SYSTEMS, std::size(SPORT_SYSTEMS) }, { "Trad", TRAD_SYSTEMS, std::size(TRAD_SYSTEMS) } };

struct Grade { std::string label, key; };

const std::vector<Grade>& gradesOf(int kind, int system) {
  static std::vector<Grade> kept[3][8];                  // a long session looks them up a mark at a time
  static_assert(std::size(BOULDER_SYSTEMS) <= 8 && std::size(SPORT_SYSTEMS) <= 8 && std::size(TRAD_SYSTEMS) <= 8);
  std::vector<Grade>& out = kept[kind][system];
  if (!out.empty()) return out;
  std::string all = KINDS_OF[kind].systems[system].grades;
  for (size_t at = 0; at < all.size();) {
    size_t end = std::min(all.find(' ', at), all.size());
    std::string one = all.substr(at, end - at);
    size_t eq = one.find('=');
    out.push_back({ one.substr(0, eq), eq == std::string::npos ? one : one.substr(eq + 1) });
    at = end + 1;
  }
  return out;
}

int kind = BOULDER;                       // climbing type of the session here
uint8_t systemOf[3] = { 0, 0, 0 };        // grade type by kind, remembered
std::vector<Grade> grades;                // those two's

std::vector<int> kindsHere() {
  return localApp == OUTSIDE ? std::vector<int>{ BOULDER, TRAD, SPORT } : std::vector<int>{ SPORT, BOULDER };
}

// =====================================================================
//  Tabata and the general timer
// =====================================================================

struct Phase { char kind; int left; int rep; };   // c counting in, w work, r rest, o over

enum Run { READY, GOING, PAUSED, OVER };
int  timerApp = NO_APP;              // TABATA or TIMER while one is open
Run  run = READY;
int32_t  ranMs = 0;                  // up to goingSince, below 0 while counting in
uint32_t goingSince = 0;
int64_t  runStartAt = 0;
int  work = 60, rest = 60, reps = 20, countdownS = 60;
int  gradeType = 0, gradeRow = 0;    // none, French, Hueco, British
const char* const GRADE_TYPES[] = { "None", "French", "Hueco", "British" };

bool running() { return timerApp != NO_APP && (run == GOING || run == PAUSED); }

int32_t runMs() { return ranMs + (run == GOING ? (int32_t)(millis() - goingSince) : 0); }

// no rest after the last rep
int totalS() { return timerApp == TIMER ? countdownS : reps * (work + rest) - rest; }

Phase phaseAt(int32_t ms) {
  if (ms < 0) return { 'c', (int)((-ms + 999) / 1000), 0 };
  int s = ms / 1000;
  if (s >= totalS()) return { 'o', 0, reps };
  if (timerApp == TIMER) return { 'w', countdownS - s, 0 };
  int in = s % (work + rest);
  int rep = s / (work + rest);
  return in < work ? Phase{ 'w', work - in, rep } : Phase{ 'r', work + rest - in, rep };
}

std::vector<Grade> gradesToPick() {
  return gradeType == 1 ? gradesOf(SPORT, 0) : gradeType == 2 ? gradesOf(BOULDER, 0) : gradeType == 3 ? gradesOf(TRAD, 0) : std::vector<Grade>();
}

std::string pickedGrade() {
  std::vector<Grade> all = gradesToPick();
  if (all.empty()) return "";
  return all[std::min<int>(gradeRow, all.size() - 1)].label;
}

std::string clockText(int s) {
  char t[10];
  snprintf(t, sizeof(t), "%d:%02d", s / 60, s % 60);
  return t;
}

// =====================================================================
//  Talking to the phone
// =====================================================================

// Lines to the phone, sent a piece at a time from loop() so a long one doesn't hold up the buttons
std::string txQueue;
size_t txAt = 0;

void tell(const char* line) {
  if (!connected || !txChar) return;
  txQueue += line;
  txQueue += '\n';
}

void pollTx() {
  static uint32_t sentAt = 0;
  if (txQueue.empty()) { sentAt = millis(); return; }
  if (!connected || millis() - sentAt > 2000) { txQueue.clear(); txAt = 0; return; }   // gone, or not taking any
  size_t piece = 20;
  uint16_t mtu = server->getPeerMTU(connHandle);
  if (mtu > 23) piece = std::min((size_t)(mtu - 3), (size_t)180);
  size_t n = std::min(piece, txQueue.size() - txAt);
  txChar->setValue((const uint8_t*)txQueue.data() + txAt, n);
  if (!txChar->notify()) return;                         // its queue is full
  sentAt = millis();
  txAt += n;
  if (txAt >= txQueue.size()) { txQueue.clear(); txAt = 0; }
}

void setClock(uint32_t now);
std::string shareCode();
std::string codeOf(const char* id, int64_t start, int64_t finish, const std::string& text);
int64_t sessionNow();
void saveLocal();

// The finished session to the phone as it connects, and again till it answers
int shareTries = 0;
uint32_t shareTriedAt = 0;

void pollShare() {
  if (!linked || !toShare || !txQueue.empty() || shareTries >= 5 || (shareTries > 0 && millis() - shareTriedAt < 4000)) return;
  shareTries++;
  shareTriedAt = millis();
  tell(("{\"t\":\"session\",\"a\":\"" + sharePage + "\",\"c\":\"" + shareCode() + "\"}").c_str());
}

// The session under way here, to the phone as it changes
std::string liveText;        // its marks as last sent
uint32_t liveV = 1, liveHadV = 0;       // sent on connecting with nothing in it too
int liveTries = 0;
uint32_t liveTriedAt = 0;
uint32_t localSaves = 0;     // counted by saveLocal(), so the marks are only read again after a change
std::string marksText();

void tellLive(const std::string& text) {
  tell(("{\"t\":\"session\",\"live\":1,\"v\":" + std::to_string(liveV) + ",\"a\":\"" + APPS[localApp].page
    + "\",\"c\":\"" + codeOf(localId, startAt, sessionNow(), text) + "\"}").c_str());
}

void pollLive() {
  static uint32_t seen = UINT32_MAX;
  if (!linked || !local || !txQueue.empty()) return;
  if (seen != localSaves) {
    seen = localSaves;
    std::string text = marksText();
    if (text != liveText) { liveText = text; liveV++; liveTries = 0; }
  }
  if (liveV == liveHadV || liveTries >= 5 || (liveTries > 0 && millis() - liveTriedAt < 4000)) return;
  liveTries++;
  liveTriedAt = millis();
  tellLive(liveText);
}

// What is open here, for the app to say
std::string doingTold = "?";

void pollDoing() {
  std::string now = timerApp == TIMER ? "timer" : timerApp == TABATA ? "tabata" : local ? APPS[localApp].page : "";
  if (!linked || !txQueue.empty() || now == doingTold) return;
  doingTold = now;
  tell(("{\"t\":\"doing\",\"a\":\"" + now + "\"}").c_str());
}

void onGot(JsonDocument& msg) {
  if (strcmp(msg["id"] | "", localId) != 0) return;
  if (msg["v"].is<uint32_t>()) {
    if (!local || msg["v"].as<uint32_t>() != liveV) return;
    if (msg["ok"].as<int>()) liveHadV = liveV;
    else liveTries = 5;                                  // not taken: again once it changes
    return;
  }
  if (!toShare) return;
  shareTries = 99;
  if (msg["ok"].as<int>() && !shared) { shared = true; saveLocal(); }
}

uint32_t pastV = 1, listTold = 0;     // up with each change to the sessions kept

void sendPast(const char* id);
void removePast(const char* id);

// ---------- Pairing: a new phone gives the code on the screen once, and is known by its key after ----------
#define PAIRED_MAX     8          // phones, the one paired longest ago forgotten first
#define PAIR_TRIES     3          // wrong codes, then a wait before each new one
#define PAIR_WAIT_MS   30000
#define UNPAIRED_MS    120000     // connected this long without pairing, it is let go
char pairCode[5] = "";            // on the screen while a phone is asked for it
bool pairWaiting = false;         // a wrong code: another is on its way
uint32_t pairWrongAt = 0;
int pairWrong = 0;                // kept through reconnecting

void unlink() {
  linked = false;
  pairCode[0] = 0;
  pairWaiting = false;
  txQueue.clear();
  txAt = 0;
  dirty = true;
}

uint64_t keyOf(const char* text) {
  return strlen(text) == 16 && strspn(text, "0123456789abcdef") == 16 ? strtoull(text, nullptr, 16) : 0;
}

std::vector<uint64_t> pairedKeys() {
  Preferences prefs;
  prefs.begin("clicker");
  std::vector<uint64_t> keys(prefs.getBytesLength("pair") / sizeof(uint64_t));
  if (!keys.empty()) prefs.getBytes("pair", keys.data(), keys.size() * sizeof(uint64_t));
  prefs.end();
  return keys;
}

void keepKey(uint64_t key) {
  std::vector<uint64_t> keys = pairedKeys();
  keys.erase(std::remove(keys.begin(), keys.end(), key), keys.end());
  keys.insert(keys.begin(), key);
  if (keys.size() > PAIRED_MAX) keys.resize(PAIRED_MAX);
  Preferences prefs;
  prefs.begin("clicker");
  prefs.putBytes("pair", keys.data(), keys.size() * sizeof(uint64_t));
  prefs.end();
}

void askCode(bool wrong) {
  if (!pairCode[0]) snprintf(pairCode, sizeof(pairCode), "%04u", (unsigned)(esp_random() % 10000));
  pairWaiting = false;
  dirty = true;
  tell(wrong ? "{\"t\":\"pair\",\"wrong\":1}" : "{\"t\":\"pair\"}");
}

void welcome(JsonDocument& msg);

void onPair(JsonDocument& msg) {
  if (linked || !pairCode[0]) return;
  uint64_t key = keyOf(msg["key"] | "");
  bool right = key != 0 && strcmp(msg["code"] | "", pairCode) == 0;
  pairCode[0] = 0;
  if (!right) {
    pairWrong++;
    pairWrongAt = millis();
    pairWaiting = true;
    return;
  }
  pairWrong = 0;
  keepKey(key);
  welcome(msg);
}

void pollPair() {
  static uint32_t since = 0;
  if (!connected || linked) { since = millis(); return; }
  if (pairWaiting && (pairWrong < PAIR_TRIES || millis() - pairWrongAt > PAIR_WAIT_MS)) askCode(true);
  if (millis() - since > UNPAIRED_MS) { since = millis(); server->disconnect(connHandle); }
}

// Any button while the code is up turns the phone away
bool refusePair() {
  if (!pairCode[0]) return false;
  unlink();
  server->disconnect(connHandle);
  return true;
}

void onHi(JsonDocument& msg) {
  uint64_t key = keyOf(msg["key"] | "");
  std::vector<uint64_t> keys = pairedKeys();
  if (key != 0 && std::find(keys.begin(), keys.end(), key) != keys.end()) { welcome(msg); return; }
  linked = false;
  if (!pairWaiting && pairWrong >= PAIR_TRIES && !pairCode[0]) pairWaiting = true;   // reconnecting doesn't skip the wait
  if (!pairWaiting) askCode(false);
}

void welcome(JsonDocument& msg) {
  linked = true;
  pairCode[0] = 0;
  pairWaiting = false;
  shareTries = 0;
  liveHadV = 0;
  liveTries = 0;
  doingTold = "?";
  listTold = 0;
  if (msg["now"].is<uint32_t>()) setClock(msg["now"]);
  tell("{\"t\":\"hello\"}");
}

void cleanSlate() {
  marks.clear();
  lastDone.clear();
  for (int i = 0; i < LADDER_MAX; i++) pick[i] = 0;
}

void finished(const char* page, const std::string& text, int64_t at);
void newId();

void handleLine(const std::string& line) {
  JsonDocument msg;
  if (deserializeJson(msg, line)) return;
  const char* t = msg["t"] | "";
  dirty = true;
  if (strcmp(t, "hi") == 0) onHi(msg);
  else if (strcmp(t, "pair") == 0) onPair(msg);
  else if (!linked) return;
  else if (strcmp(t, "got") == 0) onGot(msg);
  else if (strcmp(t, "get") == 0) sendPast(msg["id"] | "");
  else if (strcmp(t, "remove") == 0) removePast(msg["id"] | "");
}

// Whole lines from what the BLE task has put by
void pollRx() {
  std::string got;
  static std::string heard;
  xSemaphoreTake(rxLock, portMAX_DELAY);
  got.swap(rxPending);
  bool another = newPhone;
  newPhone = false;
  xSemaphoreGive(rxLock);
  if (another) { unlink(); heard.clear(); }     // however quickly it followed the last
  if (got.empty()) return;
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
    xSemaphoreTake(rxLock, portMAX_DELAY);
    rxPending.clear();
    newPhone = true;
    xSemaphoreGive(rxLock);
    connHandle = info.getConnHandle();
    connected = true;
    dirty = true;
  }
  void onDisconnect(NimBLEServer* s, NimBLEConnInfo& info, int reason) override {
    connected = false;
    dirty = true;
    if (!bleQuiet) NimBLEDevice::startAdvertising();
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
//  The session on show: its ladder
// =====================================================================

int rowCount() { return grades.size(); }
int rowAt() { return std::max(0, std::min((int)pick[kind], rowCount() - 1)); }

std::string rowLabel(int i) { return grades[i].label; }

// the row of the grades on show a mark is on: its own, or after a change of grade type the first kept as the same
int rowOf(const Mark& m, const std::string& key) {
  if (m.system == systemOf[m.ladder]) return m.row;
  for (size_t i = 0; i < grades.size(); i++) if (grades[i].key == key) return i;
  return -1;
}

const Grade& gradeOf(const Mark& m) { return gradesOf(m.ladder, m.system)[m.row]; }

std::vector<int> tally;      // sends by row

void countUp() {
  tally.assign(grades.size(), 0);
  for (const Mark& m : marks) {
    if (m.ladder != kind || m.style & UNDONE || m.style == FALL) continue;
    int row = m.system == systemOf[kind] ? m.row : rowOf(m, gradeOf(m).key);
    if (row >= 0) tally[row]++;
  }
}

int sendsOn(int i) { return tally[i]; }

std::string firstWord(const std::string& s) { return s.substr(0, s.find(' ')); }

std::string markName(const Mark& m) {
  return gradeOf(m).label + " " + STYLE_NAMES[m.style & ~UNDONE];
}

int32_t nowS() { return (int32_t)time(nullptr); }

std::string ago(int32_t at) {
  int s = std::max<int32_t>(0, nowS() - at);
  char t[16];
  if (s < 60) snprintf(t, sizeof(t), "%dsec ago", s);
  else if (s < 3600) snprintf(t, sizeof(t), "%dmin ago", s / 60);
  else snprintf(t, sizeof(t), "%dhr ago", std::min(s / 3600, 99));
  return t;
}

void didLast(const std::string& what) {
  lastDone = what;
  lastDoneAt = nowS();
  lastDoneLit = millis() + 1200;
}

// =====================================================================
//  Kept in flash, shared over NFC or Bluetooth
// =====================================================================

#ifndef SHARE_EVERY_S
#define SHARE_EVERY_S 300           // how often it wakes to put the minutes since right
#endif
#define CHECK_EVERY_S (SHARE_EVERY_S * 2)   // and with nothing to share - see wokenByTimer()
const uint32_t SHARE_FOR_MIN = 2880;

bool clockSet(int64_t at) { return at > 1700000000; }

void newId() { snprintf(localId, sizeof(localId), "%06x", (unsigned)(esp_random() & 0xFFFFFF)); }

// ---------- The log: an NVS of its own in the partition the core sets aside for files ----------
// h<id> is a finished session's PastHead and t<id> its marks as shared; m0, m1... the marks of
// the one under way, a block each, so that a mark writes one block and not the session

struct PastHead {
  uint32_t seq;             // higher is later
  uint8_t shared;
  char page[11];
  int64_t start, finish;
};
struct Past { std::string id; PastHead head; };
std::vector<Past> past;     // latest first

const size_t BLOCK = 64;    // marks
const size_t BLOCKS = (OWN_MAX + BLOCK - 1) / BLOCK;

nvs_handle_t logStore() {
  static nvs_handle_t store = 0;
  static bool tried = false;
  if (tried) return store;
  tried = true;
  const esp_partition_t* part = esp_partition_find_first(ESP_PARTITION_TYPE_DATA, ESP_PARTITION_SUBTYPE_ANY, "spiffs");
  if (!part) return 0;
  esp_err_t err = nvs_flash_init_partition_ptr(part);
  if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {   // never used for this
    nvs_flash_erase_partition_ptr(part);
    err = nvs_flash_init_partition_ptr(part);
  }
  if (err != ESP_OK || nvs_open_from_partition("spiffs", "log", NVS_READWRITE, &store) != ESP_OK) store = 0;
  return store;
}

void dropPast(size_t i) {
  nvs_erase_key(logStore(), ("h" + past[i].id).c_str());
  nvs_erase_key(logStore(), ("t" + past[i].id).c_str());
  past.erase(past.begin() + i);
  pastV++;
}

// The oldest sessions go to make room. One already there and the same isn't written again
bool keepBlob(const std::string& key, const void* data, size_t size) {
  esp_err_t err;
  while ((err = nvs_set_blob(logStore(), key.c_str(), data, size)) == ESP_ERR_NVS_NOT_ENOUGH_SPACE && !past.empty()) dropPast(past.size() - 1);
  return err == ESP_OK;
}

std::string readBlob(const std::string& key) {
  size_t size = 0;
  if (nvs_get_blob(logStore(), key.c_str(), nullptr, &size) != ESP_OK || size == 0) return "";
  std::string out(size, 0);
  return nvs_get_blob(logStore(), key.c_str(), &out[0], &size) == ESP_OK ? out : "";
}

void saveMarks() {
  size_t n = local ? marks.size() : 0;
  for (size_t b = 0; b < BLOCKS; b++) {
    std::string key = "m" + std::to_string(b);
    if (b * BLOCK < n) keepBlob(key, &marks[b * BLOCK], std::min(BLOCK, n - b * BLOCK) * sizeof(Mark));
    else nvs_erase_key(logStore(), key.c_str());
  }
  nvs_commit(logStore());
}

void keepPast(const std::string& id, PastHead head, const std::string* text) {
  auto was = std::find_if(past.begin(), past.end(), [&](const Past& p) { return p.id == id; });
  // finished again, it is the latest again
  if (was != past.end() && !text) head.seq = was->head.seq;
  else {
    head.seq = 1;
    for (const Past& p : past) head.seq = std::max(head.seq, p.head.seq + 1);
  }
  if (was != past.end() && !text && memcmp(&head, &was->head, sizeof(head)) == 0) return;
  if (was != past.end()) past.erase(was);
  pastV++;
  while (text && past.size() >= PAST_MAX) dropPast(past.size() - 1);
  if (text && !keepBlob("t" + id, text->data(), text->size())) return;
  if (!keepBlob("h" + id, &head, sizeof(head))) return;
  nvs_commit(logStore());
  past.push_back({ id, head });
  std::sort(past.begin(), past.end(), [](const Past& a, const Past& b) { return a.head.seq > b.head.seq; });
}

// The one on the tag; its marks only as it is finished
void keepShared(bool withMarks) {
  PastHead head = {};
  head.shared = shared;
  strncpy(head.page, sharePage.c_str(), sizeof(head.page) - 1);
  head.start = startAt;
  head.finish = finishAt;
  keepPast(localId, head, withMarks ? &shareMarks : nullptr);
}

void loadPast() {
  past.clear();
  std::vector<std::string> texts;
  nvs_iterator_t it = nullptr;
  esp_err_t err = logStore() ? nvs_entry_find_in_handle(logStore(), NVS_TYPE_BLOB, &it) : ESP_FAIL;
  while (err == ESP_OK) {
    nvs_entry_info_t info;
    nvs_entry_info(it, &info);
    std::string id = info.key + 1;
    if (info.key[0] == 't') texts.push_back(id);
    PastHead head;
    size_t size = sizeof(head);
    if (info.key[0] == 'h' && nvs_get_blob(logStore(), info.key, &head, &size) == ESP_OK && size == sizeof(head)) past.push_back({ id, head });
    err = nvs_entry_next(&it);
  }
  nvs_release_iterator(it);
  std::sort(past.begin(), past.end(), [](const Past& a, const Past& b) { return a.head.seq > b.head.seq; });
  // marks the power went before the head of
  for (const std::string& id : texts) {
    if (std::none_of(past.begin(), past.end(), [&](const Past& p) { return p.id == id; })) nvs_erase_key(logStore(), ("t" + id).c_str());
  }
}

// Their times moved with the clock, unless they are real ones already
void shiftPast(int64_t by) {
  if (by == 0) return;
  pastV++;
  for (size_t i = 0; i < past.size(); i++) {
    PastHead& head = past[i].head;
    if (clockSet(head.start)) continue;
    head.start += by;
    head.finish += by;
    nvs_set_blob(logStore(), ("h" + past[i].id).c_str(), &head, sizeof(head));
  }
  nvs_commit(logStore());
}

// Firmware 1.2's log, once this version is staying
const char* const OLD_KEYS[] = { "lLog", "lMarks", "bMarks", "bId", "bPage", "bStart", "bFinish" };

void dropOldLog() {
  Preferences prefs;
  prefs.begin("clicker");
  for (const char* key : OLD_KEYS) if (prefs.isKey(key)) prefs.remove(key);
  prefs.end();
}

// The session, its times as lengths in case the clock goes with the power
void saveLocal() {
  localSaves++;
  Preferences prefs;
  prefs.begin("clicker");
  prefs.putUChar("lRun", local ? 1 : toShare ? 2 : 0);
  if (local || toShare) {
    prefs.putString("lId", localId);
    prefs.putLong64("lStart", startAt);
    prefs.putLong64("lFinish", finishAt);
  }
  prefs.putLong64("lSeen", time(nullptr));
  prefs.putLong64("lLast", lastAt);
  if (local) {
    prefs.putUChar("lApp", localApp);
    prefs.putUChar("lKind", kind);
    prefs.putBool("lRe", reopened);
    prefs.putLong64("lGap", gap);
  } else if (toShare) {
    prefs.putString("lPage", sharePage.c_str());
    prefs.putBool("lShared", shared);
  }
  prefs.end();
  if (toShare) keepShared(false);
  saveMarks();
}

std::string ownId;                       // as typed, empty for the chip's

std::string clickerId() {
  if (!ownId.empty()) return ownId;
  uint64_t mac = ESP.getEfuseMac();      // its first byte lowest
  char id[5];
  snprintf(id, sizeof(id), "%02x%02x", (unsigned)(mac >> 32 & 0xFF), (unsigned)(mac >> 40 & 0xFF));
  return id;
}

std::string clickerName() { return NAME_PREFIX + clickerId(); }

// The name goes in the scan response, as the service nearly fills the advert
void setAdvert() {
  NimBLEDevice::setDeviceName(clickerName());
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->stop();
  adv->clearData();
  adv->addServiceUUID(NUS_SERVICE);
  adv->enableScanResponse(true);
  adv->setName(clickerName());
  if (!connected) adv->start();          // else as it disconnects
}

void saveId(const std::string& id) {
  if (id == ownId) return;
  ownId = id;
  Preferences prefs;
  prefs.begin("clicker");
  prefs.putString("name", ownId.c_str());
  prefs.end();
  setAdvert();
}

// What is set in the menus, for next time
void saveSettings() {
  Preferences prefs;
  prefs.begin("clicker");
  uint16_t now[] = { systemOf[0], systemOf[1], systemOf[2], (uint16_t)work, (uint16_t)rest, (uint16_t)reps, (uint16_t)gradeType, (uint16_t)gradeRow, (uint16_t)countdownS };
  uint16_t was[9] = {};
  if (prefs.getBytes("set", was, sizeof(was)) != sizeof(was) || memcmp(now, was, sizeof(was)) != 0) prefs.putBytes("set", now, sizeof(now));
  prefs.putBool("mute", muted);
  prefs.end();
}

void loadSettings() {
  Preferences prefs;
  prefs.begin("clicker");
  uint16_t s[9];
  if (prefs.getBytes("set", s, sizeof(s)) == sizeof(s)) {
    for (int i = 0; i < 3; i++) systemOf[i] = s[i] < KINDS_OF[i].count ? s[i] : 0;
    work = s[3]; rest = s[4]; reps = s[5]; gradeType = s[6] & 3; gradeRow = s[7]; countdownS = s[8];
  }
  muted = prefs.getBool("mute", false);
  if (prefs.isKey("name")) ownId = prefs.getString("name", "").c_str();
  // the older firmware's, which would leave no room for the log
  for (const char* key : { "t_boulder", "t_trad", "t_gilford", "t_dansloft" }) if (prefs.isKey(key)) prefs.remove(key);
  prefs.end();
}

int64_t sessionNow() { return time(nullptr) - gap; }

// The start moved with the clock; a re-opened one's is right already
void moveStart(int64_t by) {
  if (local && reopened && clockSet(startAt)) gap += by;
  else startAt += by;
}

void setClock(uint32_t now) {
  int64_t by = (int64_t)now - time(nullptr);
  timeval tv = { (time_t)now, 0 };
  settimeofday(&tv, nullptr);
  for (Mark& m : marks) m.at += by;
  lastDoneAt += by;
  runStartAt += by;
  if (lastAt != 0 && !clockSet(lastAt)) lastAt += by;
  shiftPast(by);
  if (!local && (!toShare || clockSet(startAt))) return;   // a finished one's are already right
  moveStart(by);
  if (toShare) finishAt += by;
  saveLocal();
  tagOk = false;
}

void loadGrades() {
  grades = gradesOf(kind, systemOf[kind]);
  countUp();
}

// the marks as they are shared, less any undone
std::string marksText() {
  std::string text;
  for (const Mark& m : marks) {
    if (m.style & UNDONE) continue;
    if (!text.empty()) text += '-';
    text += STYLE_KEYS[m.style];
    text += gradeOf(m).key;
  }
  return text;
}

// A finished one from before, on the tag and ready to share again
void showPast(size_t i) {
  Past p = past[i];
  std::string text = readBlob("t" + p.id);
  if (text.empty()) return;
  strncpy(localId, p.id.c_str(), sizeof(localId) - 1);
  startAt = p.head.start;
  finishAt = p.head.finish;
  sharePage = p.head.page;
  shareMarks = text;
  shared = p.head.shared;
  tagPart = 0;
  toShare = true;
  shareTries = 0;
  homeOpen = false;
  tagOk = false;
  tagTriedAt = 0;
  saveLocal();
}

void finished(const char* page, const std::string& text, int64_t at) {
  finishAt = lastAt = at;
  local = false;
  toShare = true;
  shared = false;
  sharePage = page;
  shareMarks = text;
  tagPart = 0;
  shareTries = 0;
  homeOpen = false;
  tagOk = false;
  tagTriedAt = 0;
  keepShared(true);
  saveLocal();
}

void startLocal(int app) {
  localApp = app;
  kind = app == OUTSIDE ? TRAD : BOULDER;
  cleanSlate();
  newId();
  startAt = time(nullptr);
  finishAt = gap = 0;
  reopened = false;
  liveText.clear();
  liveV = 1;
  liveHadV = 0;
  liveTries = 0;
  local = true;
  toShare = false;
  tagOk = false;
  screen = MAIN;
  loadGrades();
  saveLocal();
}

void endLocal(bool keep, int64_t at = sessionNow()) {
  std::string text = keep ? marksText() : "";
  local = false;
  if (text.empty()) {
    tagOk = false;
    tagTriedAt = 0;
    saveLocal();
    if (keep) showToast("Nothing logged");
  } else finished(APPS[localApp].page, text, at);
  cleanSlate();
}

uint32_t minutesSince() { return std::max<int64_t>(0, (time(nullptr) - finishAt) / 60); }

std::string codeOf(const char* id, int64_t start, int64_t finish, const std::string& text) {
  char times[48];
  bool known = clockSet(start);
  int64_t since = std::max<int64_t>(0, (time(nullptr) - finish) / 60);
  // five figures, so only their own block changes
  snprintf(times, sizeof(times), "%s.%lld.%lld.%05u.", id, known ? (long long)start : 0LL,
    (long long)std::max<int64_t>(0, (finish - start + 30) / 60), known ? 0u : (unsigned)std::min<int64_t>(since, 99999));
  return times + text;
}

std::string shareCode() { return codeOf(localId, startAt, finishAt, shareMarks); }

// The marks in pieces the tag has room for, split between marks
std::vector<std::string> tagParts() {
  std::vector<std::string> parts;
  size_t from = 0;
  while (shareMarks.size() - from > TAG_MAX) {
    size_t dash = shareMarks.rfind('-', from + TAG_MAX);
    parts.push_back(shareMarks.substr(from, dash - from));
    from = dash + 1;
  }
  parts.push_back(shareMarks.substr(from));
  return parts;
}

// As shareCode(), or for a part with p<part>-<parts>-<marks in all>. before its marks
std::string tagCode() {
  std::vector<std::string> parts = tagParts();
  if (parts.size() == 1) return shareCode();
  if (tagPart >= parts.size()) tagPart = 0;
  char which[24];
  snprintf(which, sizeof(which), "p%d-%d-%d.", tagPart + 1, (int)parts.size(), (int)std::count(shareMarks.begin(), shareMarks.end(), '-') + 1);
  return codeOf(localId, startAt, finishAt, which + parts[tagPart]);
}

// Every session kept, for the app to list: its code less the marks, and how many of them
void pollList() {
  if (!linked || !txQueue.empty() || listTold == pastV) return;
  listTold = pastV;
  std::string line = "{\"t\":\"list\",\"s\":[";
  for (const Past& p : past) {
    std::string text = readBlob("t" + p.id);
    bool tabata = strcmp(p.head.page, "tabata") == 0;
    int sends = 0, falls = 0;
    for (size_t at = 0; !tabata && at < text.size(); at = std::min(text.find('-', at), text.size() - 1) + 1) (text[at] == 'f' ? falls : sends)++;
    if (line.back() == '}') line += ',';
    line += std::string("{\"a\":\"") + p.head.page + "\",\"c\":\"" + codeOf(p.id.c_str(), p.head.start, p.head.finish, tabata ? text : "")
      + "\",\"n\":" + std::to_string(sends) + ",\"f\":" + std::to_string(falls) + "}";
  }
  nvs_stats_t log = {};
  nvs_get_stats("spiffs", &log);
  const size_t ENTRY = 32, SPARE = 126;        // bytes, and the page of them NVS keeps free
  size_t room = log.free_entries > SPARE ? log.free_entries - SPARE : 0;
  tell((line + "],\"used\":" + std::to_string(log.used_entries * ENTRY) + ",\"room\":" + std::to_string(room * ENTRY) + ",\"max\":" + std::to_string(PAST_MAX) + "}").c_str());
}

// One of them, asked for by the app
void sendPast(const char* id) {
  for (const Past& p : past) {
    if (p.id != id) continue;
    tell((std::string("{\"t\":\"session\",\"past\":1,\"a\":\"") + p.head.page + "\",\"c\":\"" + codeOf(id, p.head.start, p.head.finish, readBlob("t" + p.id)) + "\"}").c_str());
  }
}

// Written once the dial has rested, as it holds everything up
void turnPart(int dir) {
  int n = tagParts().size();
  if (n == 1) return;
  tagPart = (tagPart + dir + n) % n;
  tagOk = false;
  tagTriedAt = millis() - 2600;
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
    tagOk = putLink("multi-pitch.com/training/tracker/#" + sharePage + "=" + tagCode());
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
  if (running()) return;                                 // writing it would hold up the clock
  tagTriedAt = millis();
  writeNfc();
  dirty = true;
}

void loadLocal() {
  Preferences prefs;
  prefs.begin("clicker");
  marks.clear();                                         // a timer's wake may have had them already
  uint8_t kept = prefs.getUChar("lRun", 0);
  int64_t seen = prefs.getLong64("lSeen", 0), now = time(nullptr);
  lastAt = prefs.getLong64("lLast", 0);
  loadPast();
  if (prefs.isKey("bMarks")) {                           // firmware 1.2's
    PastHead head = {};
    strncpy(head.page, prefs.getString("bPage", "").c_str(), sizeof(head.page) - 1);
    head.start = prefs.getLong64("bStart", 0);
    head.finish = prefs.getLong64("bFinish", 0);
    std::string text = prefs.getString("bMarks", "").c_str();
    if (!text.empty()) keepPast(prefs.getString("bId", "").c_str(), head, &text);
  }
  if (now < seen) {                                      // moved once: this can run twice in a wake
    if (lastAt != 0 && !clockSet(lastAt)) lastAt += now - seen;
    shiftPast(now - seen);
    prefs.putLong64("lLast", lastAt);
    prefs.putLong64("lSeen", now);
  }
  if (kept == 0) { prefs.end(); return; }
  localApp = std::min<int>(prefs.getUChar("lApp", 0), OUTSIDE);
  kind = std::min<int>(prefs.getUChar("lKind", BOULDER), TRAD);
  strncpy(localId, prefs.getString("lId", "").c_str(), sizeof(localId) - 1);
  startAt = prefs.getLong64("lStart", 0);
  finishAt = prefs.getLong64("lFinish", 0);
  reopened = kept == 1 && prefs.getBool("lRe", false);
  gap = reopened ? prefs.getLong64("lGap", 0) : 0;
  bool old = prefs.isKey("lMarks") || prefs.isKey("lLog");
  shareMarks = prefs.isKey("lMarks") ? std::string(prefs.getString("lMarks", "").c_str()) : kept == 2 ? readBlob(std::string("t") + localId) : "";
  sharePage = prefs.getString("lPage", APPS[localApp].page).c_str();
  shared = prefs.getBool("lShared", false);
  // the older firmware's has no kind, and its marks as text: that one is over
  if (kept == 1 && !prefs.isKey("lKind")) {
    kept = shareMarks.empty() ? 0 : 2;
    finishAt = seen;
  }
  // the power went and the clock with it: on from where it was last saved
  bool dated = kept == 2 && clockSet(startAt);   // finished with its times right: they stay so
  int64_t by = now < seen && !dated ? now - seen : 0;
  local = kept == 1;
  moveStart(by);
  finishAt += by;
  toShare = kept == 2 && !shareMarks.empty();
  if (local) {
    std::string log(prefs.getBytesLength("lLog"), 0);
    if (!log.empty()) prefs.getBytes("lLog", &log[0], log.size());
    else for (size_t b = 0; b < BLOCKS; b++) {
      std::string block = readBlob("m" + std::to_string(b));
      log += block;
      if (block.size() < BLOCK * sizeof(Mark)) break;
    }
    for (size_t at = 0; at + sizeof(Mark) <= log.size(); at += sizeof(Mark)) {
      Mark m = {};
      memcpy(&m, &log[at], sizeof(Mark));
      m.at += by;
      if (m.ladder > TRAD || m.system >= KINDS_OF[m.ladder].count || m.row >= gradesOf(m.ladder, m.system).size()) continue;
      marks.push_back(m);
    }
    loadGrades();
    if (lastAt == 0 && !marks.empty()) lastAt = marks.back().at;
    for (const Mark& m : marks) if (!(m.style & UNDONE)) { lastDone = markName(m); lastDoneAt = m.at; }
  }
  prefs.end();
  if (old && toShare) keepShared(true);
  if (by != 0 || old) saveLocal();
}

void sleepNow();

uint8_t dialRest() { return digitalRead(PIN_CLK) << 1 | digitalRead(PIN_DT); }

// Awake for a moment only to put the minutes since right, the screen left off. Starts up
// properly if the dial has moved or been pressed, or it is plugged into a computer: there
// is no reset to reach in the case, should a turn ever fail to wake it
void wokenByTimer() {
  Wire.begin(PIN_SDA, PIN_SCL, I2C_HZ);
  pinMode(PIN_SW, INPUT_PULLUP);
  rtc_gpio_hold_dis((gpio_num_t)PIN_CLK);
  rtc_gpio_deinit((gpio_num_t)PIN_CLK);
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

// =====================================================================
//  Drawing: the app, battery and link along the top, the rest to the app
// =====================================================================

void centred(const char* text, int y, int size) {
  oled.setTextSize(size);
  int w = strlen(text) * 6 * size;
  oled.setCursor(std::max(0, (128 - w) / 2), y);
  oled.print(text);
}

const uint8_t BOLT[] PROGMEM = { 0x0C, 0x18, 0x30, 0x7E, 0x0C, 0x18, 0x30, 0x40 };

void drawHeader(const char* left) {
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 0);
  bool said = millis() < toastUntil;
  oled.print(said ? toast : left);
  // the link: Bluetooth's rune, flashing till the app has said hi, or a cross
  if (connected) {
    if (linked || millis() / 500 % 2) {
      oled.drawFastVLine(123, 0, 9, SSD1306_WHITE);
      oled.drawLine(123, 0, 125, 2, SSD1306_WHITE);
      oled.drawLine(125, 2, 121, 6, SSD1306_WHITE);
      oled.drawLine(121, 2, 125, 6, SSD1306_WHITE);
      oled.drawLine(125, 6, 123, 8, SSD1306_WHITE);
    }
  } else {
    oled.drawLine(120, 1, 125, 6, SSD1306_WHITE);
    oled.drawLine(125, 1, 120, 6, SSD1306_WHITE);
  }
  char pct[6];
  snprintf(pct, sizeof(pct), "%d%%", battPercent());
  int x = 98 - strlen(pct) * 6;
  if (!said && (int)strlen(left) * 6 < x - 2) { oled.setCursor(x, 0); oled.print(pct); }
  oled.fillRect(99, 0, 18, 8, SSD1306_BLACK);
  if (charging) oled.drawBitmap(104, 0, BOLT, 8, 8, SSD1306_WHITE);
  else {
    oled.drawRect(101, 0, 13, 7, SSD1306_WHITE);
    oled.fillRect(114, 2, 2, 3, SSD1306_WHITE);
    oled.fillRect(102, 1, (battPercent() * 11 + 50) / 100, 5, SSD1306_WHITE);
  }
}

void drawFoot(const std::string& text, bool lit = false) {
  if (lit) oled.fillRect(0, 54, 128, 10, SSD1306_WHITE);
  oled.setTextColor(lit ? SSD1306_BLACK : SSD1306_WHITE);
  centred(text.substr(0, 21).c_str(), 55, 1);
}

const char* appName() {
  if (timerApp != NO_APP) return APPS[timerApp].name;
  if (local) return APPS[localApp].name;
  return "Clicker";
}

// The grade on show large in the middle, those either side of it smaller
void drawLadder() {
  // messages go in the foot here, over what was done last
  uint32_t until = toastUntil;
  toastUntil = 0;
  drawHeader(appName());
  toastUntil = until;

  int at = rowAt(), rows = rowCount();
  std::string label = rowLabel(at), grade = firstWord(label);
  std::string beside[2];
  if (at > 0) beside[0] = firstWord(rowLabel(at - 1));
  if (at + 1 < rows) beside[1] = firstWord(rowLabel(at + 1));
  size_t longest = std::max(beside[0].size(), beside[1].size());
  int size = 3, w, left;
  for (;; size--) {
    w = grade.size() * 6 * size + 8 - size;              // less the gap after the last letter
    left = (128 - w) / 2;
    if (size == 1 || (int)longest * 6 <= left) break;    // room for those beside it
  }
  oled.fillRoundRect(left, 12, w, 29, 3, SSD1306_WHITE);
  oled.setTextColor(SSD1306_BLACK);
  oled.setTextSize(size);
  oled.setCursor(left + 4, size == 3 ? 16 : 19);
  oled.print(grade.c_str());
  oled.setTextColor(SSD1306_WHITE);

  int small = (int)longest * 12 <= left - 2 ? 2 : 1;
  for (int i = 0; i < 2; i++) {
    if (beside[i].empty()) continue;
    int wide = beside[i].size() * 6 * small - small;
    int x = i == 0 ? (left - wide) / 2 : 128 - left + (left - wide) / 2;
    oled.setTextSize(small);
    oled.setCursor(x, small == 2 ? 19 : 23);
    oled.print(beside[i].c_str());
  }

  // under each, how many
  for (int i = -1; i <= 1; i++) {
    if (at + i < 0 || at + i >= rows) continue;
    int n = sendsOn(at + i);
    std::string under = n > 0 ? "x" + std::to_string(n) : "";
    int middle = i == 0 ? 64 : i < 0 ? left / 2 : 128 - left / 2;
    oled.setTextSize(1);
    oled.setCursor(std::max(0, middle - (int)under.size() * 3), 43);
    oled.print(under.c_str());
  }

  if (millis() < toastUntil) drawFoot(toast, true);
  else if (!lastDone.empty()) drawFoot(lastDone + " " + ago(lastDoneAt), millis() < lastDoneLit);
}

// work is white on black's opposite, to be told from rest across a room
void drawTimer() {
  drawHeader(appName());
  bool tabata = timerApp == TABATA;
  std::string grade = tabata ? pickedGrade() : "";
  if (run == READY) {
    oled.fillRoundRect(22, 17, 84, 28, 4, SSD1306_WHITE);
    oled.setTextColor(SSD1306_BLACK);
    centred("Start", 24, 2);
    drawFoot(!tabata ? clockText(countdownS)
      : std::to_string(reps) + " x " + std::to_string(work) + "s/" + std::to_string(rest) + "s" + (grade.empty() ? "" : " " + grade));
    return;
  }
  Phase p = phaseAt(runMs());
  bool lit = p.kind == 'w' && tabata && run == GOING;
  if (lit) oled.fillRect(0, 10, 128, 43, SSD1306_WHITE);
  oled.setTextColor(lit ? SSD1306_BLACK : SSD1306_WHITE);
  const char* word = run == PAUSED ? "Paused" : p.kind == 'o' ? "Done" : p.kind == 'c' ? "Ready" : p.kind == 'r' ? "Rest" : tabata ? "Work" : "";
  if (*word) centred(word, 12, 1);
  std::string left = tabata || p.kind == 'c' ? std::to_string(p.left) : clockText(p.left);
  centred(left.c_str(), 22, left.size() > 5 ? 3 : 4);
  if (tabata && p.kind != 'o') drawFoot("Rep " + std::to_string(std::min(p.rep + (p.kind == 'r' ? 2 : 1), reps)) + " of " + std::to_string(reps) + (grade.empty() ? "" : "  " + grade));
}

void drawButton(const char* text, int x, int y, bool sel) {
  if (sel) oled.fillRect(x, y, 42, 18, SSD1306_WHITE);
  else     oled.drawRect(x, y, 42, 18, SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setTextColor(sel ? SSD1306_BLACK : SSD1306_WHITE);
  oled.setCursor(x + 21 - strlen(text) * 3, y + 5);
  oled.print(text);
}

void drawShare() {
  drawHeader(shared ? "On your phone" : !nfcFound || tagOk ? "Saved" : "Saving...");
  const char* help[] = { "Tap phone to back", "for NFC upload, or", "use Bluetooth" };
  oled.setTextColor(SSD1306_WHITE);
  int parts = tagParts().size();
  if (parts > 1) {
    centred(help[0], 13, 1);
    centred(("Part " + std::to_string(tagPart + 1) + " of " + std::to_string(parts)).c_str(), 22, 1);
    centred("or use Bluetooth", 31, 1);
    oled.fillTriangle(12, 25, 15, 22, 15, 28, SSD1306_WHITE);
    oled.fillTriangle(115, 25, 112, 22, 112, 28, SSD1306_WHITE);
  } else for (int i = 0; i < 3; i++) centred(help[i], 13 + i * 9, 1);
  drawButton("Next", 43, 46, true);
}

const char* pageName(const std::string& page) {
  for (const App& app : APPS) if (page == app.page) return app.name;
  return "Clicker";
}

const char* sharedName() { return pageName(sharePage); }

// the shared marks, as w60-r60-n5 or tV3-fV3-bV4, a piece at a time
std::vector<std::string> sharedPieces() {
  std::vector<std::string> pieces;
  size_t from = 0, dash;
  while ((dash = shareMarks.find('-', from)) != std::string::npos) { pieces.push_back(shareMarks.substr(from, dash - from)); from = dash + 1; }
  if (from < shareMarks.size()) pieces.push_back(shareMarks.substr(from));
  return pieces;
}

int sharedCount(char style) {
  int n = 0;
  for (const std::string& p : sharedPieces()) if (p[0] == style) n++;
  return n;
}

int sharedValue(char key) {
  for (const std::string& p : sharedPieces()) if (p[0] == key) return atoi(p.c_str() + 1);
  return 0;
}

std::string minutesText(int m) { return m < 60 ? std::to_string(m) + "m" : std::to_string(m / 60) + "h " + std::to_string(m % 60) + "m"; }

// Where a grade's key comes on the ladders the keys are from, -1 for none
int keyRank(const std::string& key) {
  static const std::pair<int, int> keyed[] = { { BOULDER, 0 }, { BOULDER, 2 }, { SPORT, 0 }, { TRAD, 0 } };
  int base = 0;
  for (const auto& ks : keyed) {
    const std::vector<Grade>& all = gradesOf(ks.first, ks.second);
    for (size_t i = 0; i < all.size(); i++) if (all[i].key == key) return base + i;
    base += 100;
  }
  return -1;
}

struct Column { int rank; std::string key; int sends, flashes, dogs; };
int statsFrom = 0;           // the first column on show, moved by the dial

// Sends by grade, every grade from the easiest to the hardest climbed
std::vector<Column> gradeColumns() {
  std::vector<Column> cols;
  for (const std::string& p : sharedPieces()) {
    std::string key = p.substr(1);
    int rank = keyRank(key);
    if (rank < 0) continue;
    auto at = std::find_if(cols.begin(), cols.end(), [&](const Column& c) { return c.rank == rank; });
    if (at == cols.end()) { cols.push_back({ rank, key, 0, 0, 0 }); at = cols.end() - 1; }
    if (p[0] != 'f') at->sends++;
    if (p[0] == 'b') at->flashes++;
    if (p[0] == 'd') at->dogs++;
  }
  std::sort(cols.begin(), cols.end(), [](const Column& a, const Column& b) { return a.rank < b.rank; });
  std::vector<Column> out;
  for (size_t i = 0; i < cols.size(); i++) {
    if (i > 0 && cols[i].rank / 100 == cols[i - 1].rank / 100) {
      int k = cols[i].rank / 100;
      const std::vector<Grade>& all = gradesOf(k == 3 ? TRAD : k == 2 ? SPORT : BOULDER, k == 1 ? 2 : 0);
      for (int r = cols[i - 1].rank + 1; r < cols[i].rank; r++) out.push_back({ r, all[r % 100].key, 0, 0, 0 });
    }
    out.push_back(cols[i]);
  }
  return out;
}

const int STATS_COL_MIN = 18;   // wide enough for "V10"

void drawStats() {
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  if (sharePage == "tabata") {
    drawHeader(sharedName());
    std::string rows[4][2];
    rows[0][0] = "Time";  rows[0][1] = clockText(sharedValue('l'));
    rows[1][0] = "Reps";  rows[1][1] = std::to_string(sharedValue('n'));
    rows[2][0] = "Work";  rows[2][1] = std::to_string(sharedValue('w')) + "s";
    rows[3][0] = "Rest";  rows[3][1] = std::to_string(sharedValue('r')) + "s";
    for (int i = 0; i < 4; i++) {
      oled.setCursor(2, 11 + i * 9);
      oled.print(rows[i][0].c_str());
      oled.setCursor(126 - rows[i][1].size() * 6, 11 + i * 9);
      oled.print(rows[i][1].c_str());
    }
    drawButton("Next", 43, 46, true);
    return;
  }
  std::string head = std::string(sharedName()) + " " + minutesText(std::max<int64_t>(0, (finishAt - startAt + 30) / 60));
  drawHeader(head.c_str());
  std::vector<Column> cols = gradeColumns();
  if (cols.empty()) return;
  int fit = std::min<int>(cols.size(), 128 / STATS_COL_MIN);
  statsFrom = std::max(0, std::min<int>(statsFrom, cols.size() - fit));
  int w = std::min(24, 128 / fit), left = (128 - w * fit) / 2;
  int most = 1;
  for (const Column& c : cols) most = std::max(most, c.sends);
  const int top = 20, base = 54;            // a count above each bar, the grade below
  oled.drawFastHLine(0, base, 128, SSD1306_WHITE);
  for (int i = 0; i < fit; i++) {
    const Column& c = cols[statsFrom + i];
    int x = left + i * w, bw = w - 4;
    int h = c.sends * (base - top) / most, fh = c.flashes * (base - top) / most, dh = c.dogs * (base - top) / most;
    // flashes hollow at the foot, ticks filled above, dogs faint on top
    if (fh > 0) oled.drawRect(x + 2, base - fh, bw, fh, SSD1306_WHITE);
    if (h - dh > fh) oled.fillRect(x + 2, base - h + dh, bw, h - dh - fh, SSD1306_WHITE);
    for (int y = base - h; y < base - h + dh; y++)
      for (int i = y % 2; i < bw; i += 2) oled.drawPixel(x + 2 + i, y, SSD1306_WHITE);
    if (c.sends > 0) {
      std::string n = std::to_string(c.sends);
      oled.setCursor(x + w / 2 - n.size() * 3, base - h - 9);
      oled.print(n.c_str());
    }
    std::string label = c.key.size() * 6 > (size_t)w && c.key[0] == 'f' ? c.key.substr(1) : c.key;
    oled.setCursor(x + w / 2 - label.size() * 3, 57);
    oled.print(label.c_str());
  }
  // more off either side
  if (statsFrom > 0) oled.fillTriangle(0, 36, 3, 33, 3, 39, SSD1306_WHITE);
  if (statsFrom + fit < (int)cols.size()) oled.fillTriangle(127, 36, 124, 33, 124, 39, SSD1306_WHITE);
}

void drawLocked() {
  oled.setTextColor(SSD1306_WHITE);
  centred("Locked", 8, 3);
  centred("unlock, via switch", 42, 1);
  centred("on right", 53, 1);
}

void drawPair() {
  drawHeader("Code");
  centred(pairCode, 24, 4);
}

struct Line { std::string left, right; bool struck; };

// Any list: five at a time, following the one picked out
void drawList(const char* head, int count, int at, Line (*line)(int), bool onValue = false) {
  const int high = 10, top = 13, shown = 5;
  drawHeader(head);
  int from = std::max(0, std::min(at - 2, count - shown));
  int wide = count > shown ? 124 : 128;
  for (int i = from; i < std::min(count, from + shown); i++) {
    Line l = line(i);
    int y = top + (i - from) * high;
    bool sel = i == at;
    int valueAt = wide - 2 - l.right.size() * 6;
    if (sel) oled.fillRect(0, y, wide, high, SSD1306_WHITE);
    oled.setTextSize(1);
    oled.setTextColor(sel ? SSD1306_BLACK : SSD1306_WHITE);
    oled.setCursor(2, y + 1);
    oled.print(l.left.substr(0, 20).c_str());
    if (l.struck) oled.drawFastHLine(1, y + 4, l.left.size() * 6, sel ? SSD1306_BLACK : SSD1306_WHITE);
    if (sel && onValue) {
      oled.fillRect(valueAt - 2, y + 1, l.right.size() * 6 + 3, high - 2, SSD1306_BLACK);
      oled.setTextColor(SSD1306_WHITE);
    }
    oled.setCursor(valueAt, y + 1);
    oled.print(l.right.c_str());
  }
  if (count > shown) {
    int all = shown * high, size = std::max(6, all * shown / count);
    oled.fillRect(126, top + (all - size) * from / (count - shown), 2, size, SSD1306_WHITE);
  }
}

// the apps, then re-opening a finished session once there are any
int homeCount() { return APP_COUNT +  (past.empty() ? 0 : 1); }
Line homeLine(int i) { return { i < APP_COUNT ? APPS[i].name : "Reopen session", "", false }; }

// latest first, then the way out: "Gym 28 Dec" and how long, or how long ago if it never had the date
Line pastLine(int i) {
  if (i == (int)past.size()) return { "Close menu", "", false };
  const PastHead& head = past[i].head;
  std::string name = pageName(head.page), when = ago(head.finish);
  if (clockSet(head.start)) {
    time_t at = head.start;
    char day[8];
    strftime(day, sizeof(day), "%e %b", gmtime(&at));
    when = day[0] == ' ' ? day + 1 : day;
  }
  Line l = { name + " " + when, minutesText(std::max<int64_t>(0, (head.finish - head.start + 30) / 60)), false };
  if (l.left.size() + l.right.size() > 20) l.right.clear();
  return l;
}

Line menuLine(int i) {
  bool graded = gradeType > 0;
  switch (menuItems[i]) {
    case I_KIND:    return { "Climbing type", "", false };
    case I_SYSTEM:  return { "Grade type", "", false };
    case I_UNDO:    return { "Undo", "", false };
    case I_FINISH:  return { timerApp == NO_APP ? "Finish session" : "Finish", "", false };
    case I_DISCARD: return { "Discard session", "", false };
    case I_WORK:    return { "Work", std::to_string(work) + "s", false };
    case I_REST:    return { "Rest", std::to_string(rest) + "s", false };
    case I_REPS:    return { "Reps", std::to_string(reps), false };
    case I_GRADES:  return { "Grade Type", GRADE_TYPES[gradeType], false };
    case I_GRADE:   return { "Grade", graded ? pickedGrade() : "n/a", false };
    case I_TIME:    return { "Time", clockText(countdownS), false };
    case I_TEST:    return { "Test", "", false };
    case I_ID:      return { "ID", clickerId(), false };
    case I_UPDATE:  return { "Firmware update", "v" FW_VERSION, false };
    case I_MUTE:    return { "Mute", muted ? "On" : "Off", false };
    case I_POWER:   return { "Power Off", "", false };
    case I_CLOSE:   return { "Close menu", "", false };
  }
  return {};
}

Line resumeLine(int i) { return { i == 0 ? std::string("Resume ") + APPS[localApp].name : "New session", "", false }; }

int kindCount() { return kindsHere().size(); }
Line kindLine(int i) {
  int k = kindsHere()[i];
  return { KINDS_OF[k].name, k == kind ? "*" : "", false };
}

Line systemLine(int i) { return { KINDS_OF[kind].systems[i].name, i == systemOf[kind] ? "*" : "", false }; }

// latest first, then the way out
Line historyLine(int i) {
  if (i == (int)marks.size()) return { "Close menu", "", false };
  const Mark& m = marks[marks.size() - 1 - i];
  return { markName(m), ago(m.at), (m.style & UNDONE) != 0 };
}

const char* askText() {
  switch (question) {
    case Q_FINISH:  return timerApp == TABATA ? "Finish Tabata?" : timerApp == TIMER ? "Finish timer?" : "Finish session?";
    case Q_DISCARD: return "Discard session?";
    case Q_REPLACE: return "Replace last session?";
    case Q_CLEAR:   return "Finish?";
  }
  return "";
}

void drawAsk() {
  drawHeader(question == Q_CLEAR || question == Q_REPLACE ? sharedName() : appName());
  oled.setTextColor(SSD1306_WHITE);
  centred(askText(), 17, 1);
  if (question == Q_CLEAR) {
    // too long for buttons: one under the other, Close Session first
    const char* opts[2] = { "Close Session", "Re-open session" };
    for (int i = 0; i < 2; i++) {
      bool sel = i == confirmPos;
      int y = 30 + i * 17;
      if (sel) oled.fillRect(14, y, 100, 15, SSD1306_WHITE);
      else     oled.drawRect(14, y, 100, 15, SSD1306_WHITE);
      oled.setTextColor(sel ? SSD1306_BLACK : SSD1306_WHITE);
      oled.setCursor(64 - strlen(opts[i]) * 3, y + 4);
      oled.print(opts[i]);
    }
    return;
  }
  const char* opts[2] = { "No", "Yes" };
  for (int i = 0; i < 2; i++) drawButton(opts[i], 14 + i * 58, 34, i == confirmPos);
}

enum View { V_TIMER, V_LADDER, V_SHARE, V_HOME };

View view() {
  if (timerApp != NO_APP) return V_TIMER;
  if (local) return V_LADDER;
  if (homeOpen) return V_HOME;
  return toShare ? V_SHARE : V_HOME;
}

void drawMain() {
  switch (view()) {
    case V_TIMER:  drawTimer(); break;
    case V_LADDER: drawLadder(); break;
    case V_SHARE:  drawShare(); break;
    case V_HOME:   drawList("Menu", homeCount(), homePos, homeLine); break;
  }
}

// The whole screen as a climb is marked: a tick drawn in, a flash blinking, a fall dropping, a dog's Zs one by one
bool markAnimating() { return markAnimAt != 0 && millis() - markAnimAt < MARK_ANIM_MS; }

void thickLine(int x0, int y0, int x1, int y1, uint16_t c) {
  for (int d = -2; d <= 2; d++) oled.drawLine(x0, y0 + d, x1, y1 + d, c);
}

void drawZ(int x, int y, int size, int thick) {
  oled.fillRect(x, y, size, thick, SSD1306_WHITE);
  oled.fillRect(x, y + size - thick, size, thick, SSD1306_WHITE);
  for (int d = 0; d < thick + 1; d++) oled.drawLine(x + size - 1 - d, y + thick - 1, x + thick - d, y + size - thick, SSD1306_WHITE);
}

// lastDone, as markBeep() follows remember(), is the grade and style: "V5 Flash"
void drawMarkAnim() {
  uint32_t ms = millis() - markAnimAt;
  float t = std::min(1.0f, ms / (MARK_ANIM_MS * 0.6f));
  uint16_t w = SSD1306_WHITE;
  oled.fillRect(0, 0, 128, 64, SSD1306_BLACK);
  if (markAnim == TICK) {
    // 20 then 40 long, so a third of the way on is the corner
    float first = std::min(1.0f, t * 3);
    thickLine(44, 20, 44 + 14 * first, 20 + 14 * first, w);
    if (t > 1.0f / 3) {
      float second = (t - 1.0f / 3) * 1.5f;
      thickLine(58, 34, 58 + 28 * second, 34 - 30 * second, w);
    }
  } else if (markAnim == FLASH) {
    if (ms / 100 % 2 == 0) {
      oled.fillTriangle(70, 1, 50, 24, 66, 21, w);
      oled.fillTriangle(60, 19, 76, 16, 54, 41, w);
    }
  } else if (markAnim == DOG) {
    drawZ(36, 21, 21, 4);
    if (t > 1.0f / 3) drawZ(61, 10, 16, 3);
    if (t > 2.0f / 3) drawZ(81, 2, 11, 2);
  } else {
    int y = (int)(18 * t);
    oled.fillRect(60, y, 9, 12, w);
    oled.fillTriangle(53, y + 12, 75, y + 12, 64, y + 22, w);
  }
  oled.setTextColor(w);
  centred(lastDone.c_str(), lastDone.size() * 12 <= 128 ? 47 : 51, lastDone.size() * 12 <= 128 ? 2 : 1);
}

void drawTest() {
  drawHeader("Test");
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 14);
  oled.printf("Dial  %d\n", testDial);
  oled.printf("Last  %s\n", testLast);
  oled.printf("Lock  %s\n", !lockWired ? "not wired" : locked ? "on" : "off");
  oled.printf("NFC   %s\n", nfcFound ? "ok" : "missing");
  oled.printf("Batt  %d.%02d V  %d%%\n", battMv / 1000, battMv % 1000 / 10, battPercent());
}

// =====================================================================
//  Firmware update over WiFi, from the first screen's menu: the saved
//  network, or a scan and WPS or a password typed with the dial, then
//  FW_HOST's <board>.json for the latest version (npm run release-clicker)
// =====================================================================

#define FW_HOST "https://www.multi-pitch.com/firmware/"
#define FW_BOARD "compact-c6"
#define UPDATE_MIN_BATT   30          // percent, unless charging
#define JOIN_MS           15000
#define WPS_MS            120000
#define UPDATE_TIMEOUT_MS 180000

void draw();

// A new version is only kept once it has run a few seconds (markGood), else the next start goes back
extern "C" bool verifyRollbackLater() { return true; }

void markGood() {
  static bool done = false;
  if (done) return;
  done = true;
  esp_ota_mark_app_valid_cancel_rollback();
  dropOldLog();
}

enum Upd { U_JOIN, U_SCAN, U_NETS, U_WPS, U_KEYS, U_CHECK, U_ASK, U_LOAD, U_DONE };
Upd upd = U_DONE;
struct Net { std::string ssid; int rssi; bool open, wps; };
std::vector<Net> nets;               // strongest first
Net chosen;
std::string password, savedSsid, savedPass;
enum Join { J_SAVED, J_OPEN, J_PASS, J_WPS };
Join joining = J_SAVED;
uint32_t joinAt = 0, wpsAt = 0;
bool wpsOn = false;
volatile int wpsEvent = 0;           // 1 got the network, 2 didn't; set by WiFi's task
network_event_handle_t wifiEvents = 0;
std::string newVersion, newBin, newSha, updMsg;
size_t newSize = 0;
int loadPct = 0;
bool restarting = false;

// The keys a password or the ID is typed with: a set's characters, then the next set, delete and done
const char* const KEY_SETS[] = { "abcdefghijklmnopqrstuvwxyz", "ABCDEFGHIJKLMNOPQRSTUVWXYZ", "0123456789", " !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~" };
const char* const SET_NAMES[] = { "abc", "ABC", "123", "#+=" };
enum { K_SET = -1, K_DEL = -2, K_OK = -3 };
int keySet = 0, keyPos = 0;
std::string idTyped;                  // the ID being typed

std::string& typedText() { return screen == NAMING ? idTyped : password; }

// an ID is in a hostname, so only small letters and numbers
int setAfter() { return screen == NAMING ? 2 - keySet : (keySet + 1) % 4; }

int wheelSize() { return strlen(KEY_SETS[keySet]) + 3; }

int keyAt(int i) {
  int n = strlen(KEY_SETS[keySet]);
  return i < n ? (uint8_t)KEY_SETS[keySet][i] : i == n ? K_SET : i == n + 1 ? K_DEL : K_OK;
}

std::string keyLabel(int i) {
  int k = keyAt(i);
  if (k == K_SET) return SET_NAMES[setAfter()];
  if (k == K_DEL) return "Del";
  if (k == K_OK)  return "OK";
  if (k == ' ')   return "Spc";
  return std::string(1, (char)k);
}

// by the dial it stays on the set key, so pressing again goes on round
void nextSet(bool stay) {
  keySet = setAfter();
  keyPos = stay ? strlen(KEY_SETS[keySet]) : 0;
}

bool newer(const char* a, const char* b) {
  int a1 = 0, a2 = 0, b1 = 0, b2 = 0;
  sscanf(a, "%d.%d", &a1, &a2);
  sscanf(b, "%d.%d", &b1, &b2);
  return a1 != b1 ? a1 > b1 : a2 > b2;
}

void loadWifi() {
  Preferences prefs;
  prefs.begin("clicker");
  savedSsid = prefs.getString("wSsid", "").c_str();
  savedPass = prefs.getString("wPass", "").c_str();
  prefs.end();
}

void saveWifi(const std::string& ssid, const std::string& pass) {
  if (ssid == savedSsid && pass == savedPass) return;
  Preferences prefs;
  prefs.begin("clicker");
  prefs.putString("wSsid", ssid.c_str());
  prefs.putString("wPass", pass.c_str());
  prefs.end();
  savedSsid = ssid;
  savedPass = pass;
}

void onWifiEvent(arduino_event_id_t event, arduino_event_info_t) {
  if (event == ARDUINO_EVENT_WPS_ER_SUCCESS) wpsEvent = 1;
  else if (event == ARDUINO_EVENT_WPS_ER_FAILED || event == ARDUINO_EVENT_WPS_ER_TIMEOUT || event == ARDUINO_EVENT_WPS_ER_PBC_OVERLAP) wpsEvent = 2;
}

void joinWifi(const std::string& ssid, const std::string& pass, Join how) {
  WiFi.disconnect();
  WiFi.begin(ssid.c_str(), pass.empty() ? nullptr : pass.c_str());
  joining = how;
  joinAt = millis();
  upd = U_JOIN;
}

void startScan() {
  WiFi.disconnect();
  WiFi.scanDelete();
  WiFi.scanNetworks(true);
  upd = U_SCAN;
}

void stopWps() {
  if (wpsOn) esp_wifi_wps_disable();
  wpsOn = false;
}

void openKeys() {
  if (password.empty() && chosen.ssid == savedSsid) password = savedPass;   // to put right
  keySet = 0;
  keyPos = 0;
  upd = U_KEYS;
}

void startWps() {
  WiFi.disconnect();
  esp_wps_config_t cfg;
  memset(&cfg, 0, sizeof(cfg));
  cfg.wps_type = WPS_TYPE_PBC;
  snprintf(cfg.factory_info.manufacturer, sizeof(cfg.factory_info.manufacturer), "multi-pitch.com");
  snprintf(cfg.factory_info.model_number, sizeof(cfg.factory_info.model_number), "%s", FW_BOARD);
  snprintf(cfg.factory_info.model_name, sizeof(cfg.factory_info.model_name), "Climb tracker");
  snprintf(cfg.factory_info.device_name, sizeof(cfg.factory_info.device_name), "%s", clickerName().c_str());
  wpsEvent = 0;
  wpsOn = esp_wifi_wps_enable(&cfg) == ESP_OK;
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(6, 0, 0)
  bool started = wpsOn && esp_wifi_wps_start() == ESP_OK;
#else
  bool started = wpsOn && esp_wifi_wps_start(0) == ESP_OK;
#endif
  if (!started) { stopWps(); openKeys(); return; }
  wpsAt = millis();
  upd = U_WPS;
}

void pickNet(int i) {
  chosen = nets[i];
  password.clear();
  if (chosen.open) joinWifi(chosen.ssid, "", J_OPEN);
  else if (chosen.wps) startWps();
  else openKeys();
}

void startNaming() {
  idTyped = ownId;
  keySet = keyPos = 0;
  screen = NAMING;
}

void keysDone() {
  if (screen == NAMING) { saveId(idTyped); screen = MENU; return; }
  if (password.size() < 8) { showToast("Too short"); return; }   // WPA2's least
  joinWifi(chosen.ssid, password, J_PASS);
}

void keyPress() {
  int k = keyAt(keyPos);
  if (k == K_OK) keysDone();
  else if (k == K_DEL) { if (!typedText().empty()) typedText().pop_back(); }
  else if (k == K_SET) nextSet(true);
  else if (typedText().size() < (screen == NAMING ? ID_MAX : 63)) typedText() += (char)k;
}

void startUpdate() {
  screen = MAIN;
  if (battPercent() < UPDATE_MIN_BATT && !charging) { showToast("Battery low"); return; }
  screen = UPDATE;
  restarting = false;
  bleQuiet = true;
  NimBLEDevice::stopAdvertising();
  if (connected) server->disconnect(connHandle);
  WiFi.persistent(false);              // kept in our own prefs instead
  WiFi.setHostname(clickerName().c_str());   // only taken before mode()
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);
  wifiEvents = WiFi.onEvent(onWifiEvent);
  loadWifi();
  password.clear();
  chosen = { savedSsid, 0, savedPass.empty(), false };
  if (savedSsid.empty()) startScan();
  else joinWifi(savedSsid, savedPass, J_SAVED);
}

void endUpdate() {
  stopWps();
  WiFi.scanDelete();
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  WiFi.removeEvent(wifiEvents);
  nets.clear();
  password.clear();
  savedPass.clear();
  bleQuiet = false;
  NimBLEDevice::startAdvertising();
  screen = MAIN;
}

void updateDone(const char* msg) {
  stopWps();
  WiFi.disconnect();
  updMsg = msg;
  upd = U_DONE;
}

esp_http_client_handle_t openUrl(const std::string& url, int64_t& len) {
  esp_http_client_config_t cfg = {};
  cfg.url = url.c_str();
  cfg.crt_bundle_attach = esp_crt_bundle_attach;   // checks the site's certificate
  cfg.timeout_ms = 15000;
  esp_http_client_handle_t c = esp_http_client_init(&cfg);
  if (!c) return nullptr;
  if (esp_http_client_open(c, 0) == ESP_OK) {
    len = esp_http_client_fetch_headers(c);
    if (esp_http_client_get_status_code(c) == 200) return c;
  }
  esp_http_client_cleanup(c);
  return nullptr;
}

void closeUrl(esp_http_client_handle_t c) {
  esp_http_client_close(c);
  esp_http_client_cleanup(c);
}

void checkVersion() {
  upd = U_CHECK;
  draw();
  int64_t len = 0;
  esp_http_client_handle_t c = openUrl(FW_HOST FW_BOARD ".json", len);
  if (!c) { updateDone("Failed"); return; }
  std::string body;
  char buf[256];
  int n;
  while (body.size() < 2048 && (n = esp_http_client_read(c, buf, sizeof(buf))) > 0) body.append(buf, n);
  closeUrl(c);
  JsonDocument j;
  if (deserializeJson(j, body) || !j["version"].is<const char*>()) { updateDone("Failed"); return; }
  newVersion = j["version"].as<const char*>();
  newBin = j["bin"] | "";
  newSha = j["sha256"] | "";
  newSize = j["size"] | 0;
  if (!newer(newVersion.c_str(), FW_VERSION)) { updateDone("Up to date"); return; }
  if (newBin.empty() || newSha.size() != 64 || newSize == 0) { updateDone("Failed"); return; }
  confirmPos = 0;
  upd = U_ASK;
}

// Into the spare slot, checked against the JSON's size and SHA-256, then started from
void installUpdate() {
  upd = U_LOAD;
  loadPct = 0;
  draw();
  const esp_partition_t* part = esp_ota_get_next_update_partition(nullptr);
  if (!part || newSize > part->size) { updateDone("Too big"); return; }
  int64_t len = 0;
  esp_http_client_handle_t c = openUrl(FW_HOST + newBin, len);
  if (!c) { updateDone("Failed"); return; }
  esp_ota_handle_t ota = 0;
  if (len != (int64_t)newSize || esp_ota_begin(part, OTA_WITH_SEQUENTIAL_WRITES, &ota) != ESP_OK) { closeUrl(c); updateDone("Failed"); return; }
  mbedtls_sha256_context sha;
  mbedtls_sha256_init(&sha);
  mbedtls_sha256_starts(&sha, 0);
  std::vector<uint8_t> buf(4096);
  size_t got = 0;
  bool ok = true;
  while (ok && got < newSize) {
    int n = esp_http_client_read(c, (char*)buf.data(), buf.size());
    if (n <= 0) { ok = false; break; }
    ok = esp_ota_write(ota, buf.data(), n) == ESP_OK;
    mbedtls_sha256_update(&sha, buf.data(), n);
    got += n;
    int pct = got * 100 / newSize;
    if (pct != loadPct) { loadPct = pct; draw(); }
    delay(1);
  }
  closeUrl(c);
  uint8_t sum[32];
  mbedtls_sha256_finish(&sha, sum);
  mbedtls_sha256_free(&sha);
  char hex[65];
  for (int i = 0; i < 32; i++) snprintf(hex + i * 2, 3, "%02x", sum[i]);
  if (!ok || got != newSize || newSha != hex) { esp_ota_abort(ota); updateDone("Failed"); return; }
  if (esp_ota_end(ota) != ESP_OK || esp_ota_set_boot_partition(part) != ESP_OK) { updateDone("Failed"); return; }
  restarting = true;
  updateDone("Restarting");
  draw();
  saveLocal();
  delay(1000);
  esp_restart();
}

void pollUpdate() {
  if (upd == U_JOIN) {
    wl_status_t s = WiFi.status();
    if (s == WL_CONNECTED) {
      if (joining == J_WPS) saveWifi(WiFi.SSID().c_str(), WiFi.psk().c_str());
      else if (joining != J_SAVED) saveWifi(chosen.ssid, password);
      checkVersion();
      return;
    }
    // a failure left over from the last try can show for a moment
    uint32_t ms = millis() - joinAt;
    if (ms < JOIN_MS && (ms < 1500 || (s != WL_CONNECT_FAILED && s != WL_NO_SSID_AVAIL))) return;
    WiFi.disconnect();
    if (joining == J_SAVED) startScan();
    else if (joining == J_PASS) { showToast(s == WL_NO_SSID_AVAIL ? "Not found" : "Wrong password"); upd = U_KEYS; }
    else { showToast("Not connected"); startScan(); }
  } else if (upd == U_SCAN) {
    int n = WiFi.scanComplete();
    if (n == WIFI_SCAN_RUNNING) return;
    nets.clear();
    for (int i = 0; i < n; i++) {
      std::string ssid = WiFi.SSID(i).c_str();
      if (ssid.empty()) continue;
      wifi_ap_record_t* ap = (wifi_ap_record_t*)WiFi.getScanInfoByIndex(i);
      Net net = { ssid, WiFi.RSSI(i), WiFi.encryptionType(i) == WIFI_AUTH_OPEN, ap && ap->wps };
      auto had = std::find_if(nets.begin(), nets.end(), [&](const Net& m) { return m.ssid == ssid; });
      if (had == nets.end()) nets.push_back(net);
      else if (net.rssi > had->rssi) *had = net;
    }
    WiFi.scanDelete();
    std::sort(nets.begin(), nets.end(), [](const Net& a, const Net& b) { return a.rssi > b.rssi; });
    menuPos = 0;
    upd = U_NETS;
  } else if (upd == U_WPS) {
    if (wpsEvent == 1) {
      stopWps();
      WiFi.begin();                                      // with the network WPS was given
      joining = J_WPS;
      joinAt = millis();
      upd = U_JOIN;
    } else if (wpsEvent == 2 || millis() - wpsAt > WPS_MS) {
      stopWps();
      openKeys();
    }
  }
}

void turnKeys(int dir) { keyPos = (keyPos + dir + wheelSize()) % wheelSize(); }

void updStep(int dir) {
  int n = nets.size() + 1;
  if (upd == U_NETS) menuPos = (menuPos + dir + n) % n;
  else if (upd == U_KEYS) turnKeys(dir);
  else if (upd == U_WPS) { stopWps(); openKeys(); }
  else if (upd == U_ASK) confirmPos = 1 - confirmPos;
}

void updPress() {
  switch (upd) {
    case U_NETS: if (menuPos == (int)nets.size()) startScan(); else pickNet(menuPos); break;
    case U_WPS:  stopWps(); openKeys(); break;
    case U_KEYS: keyPress(); break;
    case U_ASK:  if (confirmPos == 1) installUpdate(); else endUpdate(); break;
    case U_DONE: if (!restarting) endUpdate(); break;
    default: break;
  }
}

Line netLine(int i) {
  if (i == (int)nets.size()) return { "Scan again", "", false };
  return { nets[i].ssid, "", false };
}

// What's typed so far, and the keys on a wheel: the one picked large, those either side small
void drawKeys() {
  drawHeader(screen == NAMING ? "ID" : chosen.ssid.substr(0, 15).c_str());
  oled.setTextSize(1);
  oled.setTextColor(SSD1306_WHITE);
  const std::string& text = typedText();
  std::string shown = text.size() > 20 ? text.substr(text.size() - 20) : text;
  oled.setCursor(2, 13);
  oled.print(shown.c_str());
  if (millis() / 500 % 2) oled.print("_");
  oled.drawFastHLine(0, 24, 128, SSD1306_WHITE);

  std::string label = keyLabel(keyPos);
  int w = label.size() * 12 + 6, left = 64 - w / 2;
  oled.fillRoundRect(left, 31, w, 22, 3, SSD1306_WHITE);
  oled.setTextColor(SSD1306_BLACK);
  oled.setTextSize(2);
  oled.setCursor(left + 4, 35);
  oled.print(label.c_str());
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  int n = wheelSize();
  for (int side = -1; side <= 1; side += 2) {
    int x = side < 0 ? left - 6 : left + w + 6;
    for (int i = 1; i < n; i++) {
      std::string l = keyLabel(((keyPos + side * i) % n + n) % n);
      int lw = l.size() * 6 - 1;
      if (side < 0) x -= lw;
      if (x < 0 || x + lw > 128) break;
      oled.setCursor(x, 39);
      oled.print(l.c_str());
      x += side < 0 ? -6 : lw + 6;
    }
  }
}

void drawUpdate() {
  if (upd == U_NETS) { drawList("WiFi", nets.size() + 1, menuPos, netLine); return; }
  if (upd == U_KEYS) { drawKeys(); return; }
  drawHeader(upd == U_JOIN || upd == U_WPS ? chosen.ssid.substr(0, 15).c_str() : "Firmware update");
  oled.setTextColor(SSD1306_WHITE);
  switch (upd) {
    case U_JOIN:  centred("Connecting", 28, 1); break;
    case U_SCAN:  centred("Scanning", 28, 1); break;
    case U_CHECK: centred("Checking", 28, 1); break;
    case U_WPS: {
      int32_t left = std::max<int32_t>(0, WPS_MS - (millis() - wpsAt));
      centred("WPS", 14, 1);
      centred(std::to_string((left + 999) / 1000).c_str(), 28, 3);
      break;
    }
    case U_ASK: {
      std::string q = "Install v" + newVersion + "?";
      centred(q.c_str(), 17, 1);
      drawButton("No", 14, 34, confirmPos == 0);
      drawButton("Yes", 72, 34, confirmPos == 1);
      break;
    }
    case U_LOAD:
      centred(("v" + newVersion).c_str(), 14, 1);
      oled.drawRect(14, 28, 100, 10, SSD1306_WHITE);
      oled.fillRect(16, 30, loadPct * 96 / 100, 6, SSD1306_WHITE);
      centred((std::to_string(loadPct) + "%").c_str(), 44, 1);
      break;
    case U_DONE:
      centred(updMsg.c_str(), 24, 1);
      if (!restarting) drawButton("OK", 43, 46, true);
      break;
    default: break;
  }
}

void draw() {
  oled.clearDisplay();
  if (screen == TEST) {
    drawTest();
  }
  else if (pairCode[0])       drawPair();
  else if (locked)            drawLocked();
  else if (screen == MAIN)    { drawMain(); if (markAnimating()) drawMarkAnim(); }
  else if (screen == RESUME)  drawList("Last session", 2, menuPos, resumeLine);
  else if (screen == MENU)    drawList("Menu", menuItems.size(), menuPos, menuLine, changing);
  else if (screen == KINDS)   drawList("Climbing type", kindCount(), menuPos, kindLine);
  else if (screen == SYSTEMS) drawList("Grade type", KINDS_OF[kind].count, menuPos, systemLine);
  else if (screen == HISTORY) drawList("Undo", marks.size() + 1, menuPos, historyLine);
  else if (screen == PAST)    drawList("Reopen session", past.size() + 1, menuPos, pastLine);
  else if (screen == STATS)   drawStats();
  else if (screen == UPDATE)  drawUpdate();
  else if (screen == NAMING)  drawKeys();
  else                        drawAsk();
  oled.display();
}

// =====================================================================
//  Power off (deep sleep) - a turn of the dial wakes it
// =====================================================================

void finishTimer();

void drawBye() {
  centred("Bye", 2, 2);
  oled.fillCircle(53, 35, 11, SSD1306_WHITE);
  oled.fillCircle(75, 35, 11, SSD1306_WHITE);
  oled.fillTriangle(44, 42, 84, 42, 64, 63, SSD1306_WHITE);
  oled.fillRect(53, 35, 23, 8, SSD1306_WHITE);
}

void powerOff(const char* why = "Bye") {
  if (running()) finishTimer();
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  if (!why) drawLocked();
  else if (strcmp(why, "Bye") == 0) drawBye();
  else centred(why, 24, 2);
  oled.display();
  delay(why ? 1000 : 1500);
  oled.ssd1306_command(SSD1306_DISPLAYOFF);
  saveLocal();
  if (toShare) writeNfc();

  // Wait for the dial to be released, or the same press would wake it again
  while (digitalRead(PIN_SW) == LOW) delay(10);
  delay(50);
  sleepNow();
}

void sleepNow() {
  markGood();                          // a wake is a restart, which would go back to the last version
  bool counting = toShare && !clockSet(startAt) && minutesSince() < SHARE_FOR_MIN;
  esp_sleep_enable_timer_wakeup((counting ? SHARE_EVERY_S : CHECK_EVERY_S) * 1000000ULL);
  dialAsleep = dialRest();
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
  esp_deep_sleep_start();
}

// =====================================================================
//  Actions
// =====================================================================

void markBeep(int style) {
  markAnim = style;
  markAnimAt = millis() | 1;
  if (style == FALL) beep(2000, 80);
  else if (style == DOG) beep(3000, 80);
  else beep(4000, style == FLASH ? 120 : 40);
}

void remember(int ladder, int row, int style) {
  Mark m = {};
  m.at = nowS();
  lastAt = time(nullptr);
  m.ladder = ladder;
  m.style = style;
  m.system = systemOf[ladder];
  m.row = row;
  marks.push_back(m);
  didLast(markName(m));
  countUp();
  saveLocal();
}

void mark(int style) {
  if (!local) return;
  int at = rowAt();
  if (marks.size() >= OWN_MAX) { showToast("Full"); return; }
  remember(kind, at, style);
  markBeep(style);
}

// From the undo list: takes one back, or puts it back
void toggleMark(Mark& m) {
  bool undo = !(m.style & UNDONE);
  m.style ^= UNDONE;
  didLast(gradeOf(m).label + (undo ? " Undo" : " Redo"));
  beep(undo ? 2000 : 4000, 40);
  countUp();
  saveLocal();
}

void pickKind(int i) {
  kind = kindsHere()[i];
  loadGrades();
  saveLocal();
}

// on to the same grade in the new one, or as far up it
void pickSystem(int i) {
  int at = rowAt();
  std::string key = grades[at].key;
  size_t before = grades.size();
  systemOf[kind] = i;
  loadGrades();
  int row = at * (int)grades.size() / (int)before;
  for (size_t g = 0; g < grades.size(); g++) if (grades[g].key == key) { row = g; break; }
  pick[kind] = row;
  saveSettings();
}

void moveLadder(int dir) {
  int i = rowAt() + dir;
  if (i >= 0 && i < rowCount()) pick[kind] = i;
}

// ---------- Tabata and the general timer ----------

void openMenu();

void openTimer(int app) {
  timerApp = app;
  run = READY;
  openMenu();
}

void closeTimer() {
  timerApp = NO_APP;
  run = READY;
  screen = MAIN;
  homeOpen = true;
}

void pressTimer() {
  if (run == GOING) { ranMs = runMs(); run = PAUSED; beep(2000, 60); return; }
  if (run == OVER) { run = READY; return; }
  if (run == READY) { ranMs = -COUNT_IN_S * 1000; runStartAt = time(nullptr) + COUNT_IN_S; }
  goingSince = millis();
  run = GOING;
}

// Over, or stopped short: a tabata is kept to share, as far as it got
void finishTimer() {
  int ran = std::min<int32_t>(runMs() / 1000, totalS());
  int app = timerApp;
  int cycle = work + rest;
  int done = std::min(reps, ran / cycle + (ran % cycle >= work ? 1 : 0));
  std::string grade = pickedGrade();
  closeTimer();
  if (app != TABATA) return;
  if (done <= 0) { showToast("Nothing logged"); return; }
  toShare = false;
  newId();
  startAt = runStartAt;
  char t[48];
  snprintf(t, sizeof(t), "w%d-r%d-n%d-l%d", work, rest, done, ran);
  finished("tabata", t + (grade.empty() ? "" : "-g" + grade), time(nullptr));
}

// A tick a second into each change, a long one to go, low ones to stop
void pollTimer() {
  static Phase was = { 0, 0, 0 };
  if (timerApp == NO_APP || run != GOING) return;
  lastInput = millis();                                  // stays awake
  Phase p = phaseAt(runMs());
  if (p.kind == was.kind && p.left == was.left && p.rep == was.rep) return;
  bool changed = p.kind != was.kind || p.rep != was.rep;
  was = p;
  dirty = true;
  if (p.kind == 'o') {
    for (int i = 0; i < 3; i++) { beep(4000, 350); beep(0, 150); }
    if (timerApp == TABATA) { finishTimer(); return; }
    ranMs = totalS() * 1000;
    run = OVER;
  }
  else if (p.kind == 'c') beep(2500, 80);
  else if (p.kind == 'w' && changed) beep(4000, 600);
  else if (p.kind == 'r' && changed && p.left == rest) { beep(1500, 200); beep(0, 80); beep(1500, 200); }
  else if (p.left <= 3) beep(p.kind == 'w' && timerApp == TABATA ? 1500 : 2500, 80);
}

int stepped(int value, int dir, int step, int least, int most) { return std::max(least, std::min(most, value + dir * step)); }

void changeValue(int dir) {
  switch (menuItems[menuPos]) {
    case I_WORK:   work = stepped(work, dir, 5, 5, 300); break;
    case I_REST:   rest = stepped(rest, dir, 5, 0, 300); break;
    case I_REPS:   reps = stepped(reps, dir, 1, 1, 50); break;
    case I_GRADES: gradeType = stepped(gradeType, dir, 1, 0, 3); gradeRow = 0; break;
    case I_GRADE:  gradeRow = stepped(gradeRow, dir, 1, 0, gradesToPick().size() - 1); break;
    case I_TIME: {
      // finer the shorter it is, and the same steps back down
      int from = dir > 0 ? countdownS : countdownS - 1;
      int step = from < 120 ? 5 : from < 600 ? 15 : 60;
      countdownS = stepped(countdownS, dir, step, 5, 5940);
      break;
    }
    default: break;
  }
}

// ---------- Menus ----------

void openMenu() {
  menuItems.clear();
  if (timerApp != NO_APP) {
    if (!running()) {
      if (timerApp == TABATA) menuItems = { I_WORK, I_REST, I_REPS, I_GRADES, I_GRADE };
      else menuItems = { I_TIME };
    }
    menuItems.push_back(I_FINISH);
  } else if (local) {
    menuItems = { I_KIND, I_SYSTEM };
    if (!marks.empty()) menuItems.push_back(I_UNDO);
    menuItems.push_back(I_FINISH);
    menuItems.push_back(I_DISCARD);
  } else {
    menuItems.push_back(I_TEST);
    menuItems.push_back(I_ID);
    menuItems.push_back(I_UPDATE);
  }
  menuItems.push_back(I_MUTE);
  menuItems.push_back(I_POWER);
  menuItems.push_back(I_CLOSE);
  menuPos = 0;
  changing = false;
  screen = MENU;
}

void ask(Question what) {
  question = what;
  confirmPos = 0;
  screen = ASK;
}

void openApp(int app) {
  if (app == TIMER) openTimer(app);
  else if (app == TABATA) openTimer(app);
  else startLocal(app);
}

// the finished one off the tag, kept or not by a phone
void clearShared() {
  toShare = shared = false;
  shareMarks.clear();
  tagOk = false;
  tagTriedAt = 0;
  saveLocal();
}

// The finished one running again from its marks, on the grade last climbed. It stays in the
// log as it was till finished again, so discarding it doesn't lose it
void reopenShared() {
  gap = time(nullptr) - finishAt;
  reopened = true;
  static const uint8_t keyed[][2] = { { BOULDER, 0 }, { BOULDER, 2 }, { SPORT, 0 }, { TRAD, 0 } };
  int app = sharePage == "trad" ? OUTSIDE : GYM;
  std::vector<Mark> back;
  for (const std::string& p : sharedPieces()) {
    const char* style = strchr(STYLE_KEYS, p[0]);
    if (!style) continue;
    std::string key = p.substr(1);
    for (const auto& ks : keyed) {
      const std::vector<Grade>& all = gradesOf(ks[0], ks[1]);
      auto at = std::find_if(all.begin(), all.end(), [&](const Grade& g) { return g.key == key; });
      if (at == all.end()) continue;
      Mark m = {};
      m.at = finishAt;
      m.ladder = ks[0]; m.system = ks[1]; m.row = at - all.begin();
      m.style = style - STYLE_KEYS;
      back.push_back(m);
      break;
    }
  }
  localApp = app;
  kind = back.empty() ? (app == OUTSIDE ? TRAD : BOULDER) : back.back().ladder;
  cleanSlate();
  marks = back;
  finishAt = 0;
  liveText.clear();
  liveV = 1;
  liveHadV = 0;
  liveTries = 0;
  local = true;
  toShare = shared = false;
  shareMarks.clear();
  tagOk = false;
  tagTriedAt = 0;
  homeOpen = false;
  screen = MAIN;
  loadGrades();
  if (!marks.empty()) pick[kind] = std::max(0, rowOf(marks.back(), gradeOf(marks.back()).key));
  saveLocal();
}

// A tabata can't run on, so it comes back to share
void reopenPast(size_t i) {
  homePos = 0;
  showPast(i);
  if (toShare && sharePage != "tabata") reopenShared();
}

// From the app. The one running can't go: finishing it would only put it back
void removePast(const char* id) {
  listTold = 0;                          // so the app hears either way
  auto it = std::find_if(past.begin(), past.end(), [&](const Past& p) { return p.id == id; });
  if (it == past.end() || (local && strcmp(id, localId) == 0)) return;
  size_t i = it - past.begin();
  if (toShare && strcmp(id, localId) == 0) clearShared();
  dropPast(i);
  nvs_commit(logStore());
  if (screen == PAST || (!local && timerApp == NO_APP && (screen == STATS || screen == ASK))) screen = MAIN;
  homePos = std::min(homePos, homeCount() - 1);
}

void answered(bool yes) {
  screen = MAIN;
  if (question == Q_CLEAR) {
    if (yes && sharePage != "tabata") reopenShared();
    else { clearShared(); homeOpen = true; }
    return;
  }
  if (!yes) return;
  if (question == Q_REPLACE) openApp(pendingApp);
  else if (question == Q_DISCARD) { endLocal(false); homeOpen = true; }
  else if (timerApp != NO_APP) finishTimer();
  else endLocal(true);
}

void pickItem() {
  switch (menuItems[menuPos]) {
    case I_KIND:
      menuPos = 0;
      for (int i = 0; i < kindCount(); i++) if (!kindLine(i).right.empty()) menuPos = i;
      screen = KINDS;
      break;
    case I_SYSTEM:  menuPos = systemOf[kind]; screen = SYSTEMS; break;
    case I_UNDO:    menuPos = 0; screen = HISTORY; break;
    case I_FINISH:  if (timerApp != NO_APP && !running()) closeTimer(); else ask(Q_FINISH); break;
    case I_DISCARD: ask(Q_DISCARD); break;
    case I_GRADE:   if (gradeType == 0) break;           // falls through
    case I_WORK: case I_REST: case I_REPS: case I_GRADES: case I_TIME:
      changing = !changing;
      if (!changing) saveSettings();
      break;
    case I_ID:      startNaming(); break;
    case I_UPDATE:  startUpdate(); break;
    case I_MUTE:    muted = !muted; saveSettings(); break;
    case I_POWER:   screen = MAIN; powerOff(); break;
    case I_CLOSE:   screen = MAIN; break;
    case I_TEST:
      screen = TEST; testDial = 0; testLast = "-"; report();
      break;
  }
}

// =====================================================================
//  Input
// =====================================================================

// how long the list on screen is, 0 if it isn't one
int listCount() {
  switch (screen) {
    case MENU:    return menuItems.size();
    case KINDS:   return kindCount();
    case SYSTEMS: return KINDS_OF[kind].count;
    case HISTORY: return marks.size() + 1;
    case RESUME:  return 2;
    case PAST:    return past.size() + 1;
    default:      return 0;
  }
}

// Tick and Fall together are a dog on a rope, so there each waits for the other
int heldStyle = -1;          // TICK or FALL, or -1 for none
uint32_t heldAt = 0;

bool canDog() { return screen == MAIN && view() == V_LADDER && kind != BOULDER && !pairCode[0]; }

// It was just the one: marked before anything else is done
void markHeld() {
  if (heldStyle < 0) return;
  int style = heldStyle;
  heldStyle = -1;
  mark(style);
  dirty = true;
}

void onStep(int dir) {
  if (pairCode[0]) return;
  if (screen == UPDATE) updStep(dir);
  else if (screen == NAMING) turnKeys(dir);
  else if (screen == MAIN) {
    switch (view()) {
      case V_LADDER: moveLadder(dir); break;
      case V_SHARE:  turnPart(dir); break;
      case V_HOME:   homePos = (homePos + dir + homeCount()) % homeCount(); break;
      default: break;
    }
  } else if (screen == STATS) statsFrom += dir;
  else if (screen == MENU && changing) changeValue(dir);
  else if (listCount() > 0) menuPos = (menuPos + dir + listCount()) % listCount();
  else if (screen == TEST) {
    testDial += dir;
    tested(dir > 0 ? "Dial right" : "Dial left");
  }
  else confirmPos = 1 - confirmPos;
}

void onShortPress() {
  if (refusePair()) return;
  switch (screen) {
    case MAIN:
      switch (view()) {
        case V_LADDER: mark(TICK); break;
        case V_TIMER: pressTimer(); break;
        case V_HOME:
          if (homePos >= APP_COUNT) { menuPos = 0; screen = PAST; break; }
          pendingApp = homePos;
          // a timer leaves nothing behind
          if (toShare && !shared && homePos != TIMER) ask(Q_REPLACE);
          else openApp(homePos);
          break;
        case V_SHARE: screen = STATS; statsFrom = 0; break;
      }
      break;
    case STATS:   ask(Q_CLEAR); break;
    case UPDATE:  updPress(); break;
    case NAMING:  keyPress(); break;
    case MENU:    pickItem(); break;
    case KINDS:   pickKind(menuPos); screen = MAIN; break;
    case SYSTEMS: pickSystem(menuPos); screen = MAIN; break;
    case HISTORY:
      if (menuPos >= (int)marks.size()) screen = MAIN;
      else toggleMark(marks[marks.size() - 1 - menuPos]);
      break;
    case PAST:
      screen = MAIN;
      if (menuPos < (int)past.size()) reopenPast(menuPos);
      break;
    case ASK:     answered(confirmPos == 1); break;
    case RESUME:
      screen = MAIN;
      if (menuPos == 1) { endLocal(true, lastAt); homeOpen = true; }   // the old one finished where it was left, to share
      break;
    case TEST:
      tested("Dial push");
      break;
  }
}

void closeMenus() {
  if (changing) saveSettings();
  if (screen == UPDATE) endUpdate();
  changing = false;
  screen = MAIN;
}

void onLongPress() {
  if (refusePair()) return;
  if (screen == MAIN) openMenu();
  else if (screen != RESUME) closeMenus();
}

// typing a password or the ID: Flash the next set, Fall delete, Tick done
bool typing() { return screen == NAMING || (screen == UPDATE && upd == U_KEYS); }
void pressFlash() { if (refusePair()) return; if (screen == RESUME) return; if (typing()) nextSet(false); else if (screen == MAIN) mark(FLASH); else closeMenus(); }
void pressFall()  { if (refusePair()) return; if (screen == RESUME) return; if (typing()) { if (!typedText().empty()) typedText().pop_back(); } else if (screen == MAIN) mark(FALL); else closeMenus(); }
void pressTick()  { if (refusePair()) return; if (typing()) keysDone(); else onShortPress(); }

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
      markHeld();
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

struct Button { uint8_t pin; const char* name; void (*act)(); bool down; uint32_t changeAt; };
Button buttons[] = {
  { PIN_TICK,  "Tick",  pressTick,    false, 0 },
  { PIN_FLASH, "Flash", pressFlash,   false, 0 },
  { PIN_FALL,  "Fall",  pressFall,    false, 0 },
};

void pollButtons() {
  if (heldStyle >= 0 && (locked || millis() - heldAt > DOG_MS)) markHeld();
  for (Button& b : buttons) {
    int style = b.pin == PIN_TICK ? TICK : b.pin == PIN_FALL ? FALL : FLASH;
    bool raw = digitalRead(b.pin) == LOW;
    if (raw == b.down || millis() - b.changeAt <= 25) continue;
    b.down = raw;
    b.changeAt = millis();
    if (!raw) {
      if (style == heldStyle) markHeld();
      continue;
    }
    dirty = true;
    if (locked) continue;
    lastInput = millis();
    if (screen == TEST) tested(b.name);
    else if (style != FLASH && canDog()) {
      if (heldStyle < 0) { heldStyle = style; heldAt = millis(); }
      else if (heldStyle != style) { heldStyle = -1; mark(DOG); }
    }
    else { markHeld(); b.act(); }
  }
}

void pollLock() {
  static uint32_t since = 0;
  bool now = readLock();
  if (now == locked) { since = millis(); return; }
  if (millis() - since < 50) return;
  locked = now;
  if (screen != TEST && screen != RESUME) closeMenus();
  lastInput = millis();
  dirty = true;
}

// In the serial monitor, the inputs by letter: left, right, press, hold, flash, x a fall, g a dog,
// z sleep, d the screen, m no sound till it restarts, and t the time as if from a phone. Anything else reports.
void typed(char key) {
  lastInput = millis();
  dirty = true;
  switch (key) {
    case 'l': onStep(-1); break;
    case 'r': onStep(1); break;
    case 'p': onShortPress(); break;
    case 'h': onLongPress(); break;
    case 'f': pressFlash(); break;
    case 'x': pressFall(); break;
    case 'g': if (canDog()) mark(DOG); break;
    case 'z': powerOff(); break;
    case 'm': hushed = true; break;
    case 'd':
      Serial.setTxTimeoutMs(200);
      draw();
      for (int y = 0; y < 64; y += 2) {                  // two rows to a line
        for (int x = 0; x < 128; x++) Serial.print(" '.:"[oled.getPixel(x, y) | oled.getPixel(x, y + 1) << 1]);
        Serial.println();
      }
      Serial.println("Done");
      Serial.setTxTimeoutMs(0);
      break;
    case 't': setClock(Serial.parseInt()); break;
    case '\r': case '\n': break;
    default:
      Serial.setTxTimeoutMs(200);      // all of it, this time
      report();
      Serial.printf("Screen %d, %s, up %lu s, woken by %d, clock %lld, start %lld, marks %s\n", screen, local ? "local" : toShare ? "to share" : "idle",
        millis() / 1000, esp_sleep_get_wakeup_cause(), (long long)time(nullptr), (long long)startAt, local ? marksText().c_str() : shareMarks.c_str());
      {
        nvs_stats_t used = {};
        nvs_get_stats("spiffs", &used);
        Serial.printf("%s, code %s, %u paired\n", linked ? "linked" : connected ? "connected" : "alone", pairCode, pairedKeys().size());
        Serial.printf("%u past sessions, log %u of %u used, heap %u, least %u\n", past.size(), used.used_entries, used.total_entries, ESP.getFreeHeap(), ESP.getMinFreeHeap());
      }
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

// Nothing on the board says it is charging. A computer shows on USB; a plain charger only as
// the volts going up, which a battery in use never does by itself.
void pollCharging() {
  static int lowest = 0, highest = 0;
  static bool computer = false;
  bool now = Serial.isPlugged();
  if (lowest == 0 || now != computer) {
    computer = now;
    charging = now;
    lowest = highest = battMv;
  }
  lowest = min(lowest, battMv);
  highest = max(highest, battMv);
  if (computer) return;
  if (!charging && battMv - lowest >= CHARGE_STEP_MV) { charging = true; highest = battMv; }
  else if (charging && highest - battMv >= CHARGE_STEP_MV) { charging = false; lowest = battMv; }
}

void pollBattery() {
  static uint32_t last = 0;
  static uint8_t low = 0;
  if (last != 0 && millis() - last < 2000) return;
  last = millis();
  battMv = (battMv * 7 + readBattery() * 3) / 10;
  pollCharging();
  showBattery();
  low = battMv < BATT_EMPTY_MV && !charging ? low + 1 : 0;
  if (low >= 15) powerOff("Low batt");
}

// =====================================================================
//  Setup / loop
// =====================================================================

void setup() {
  Serial.begin(115200);
  Serial.setTxTimeoutMs(0);      // never waits on a computer that isn't listening
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_TIMER) wokenByTimer();
  wakeBattery();
  for (Button& b : buttons) pinMode(b.pin, INPUT_PULLUP);
  findLock();
  locked = readLock();
  rxLock = xSemaphoreCreateMutex();

  rtc_gpio_hold_dis((gpio_num_t)PIN_CLK);
  rtc_gpio_deinit((gpio_num_t)PIN_CLK);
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
  // knocked awake in a pocket
  if (locked && esp_sleep_get_wakeup_cause() == WAKE_CAUSE) powerOff(nullptr);
  nfcFound = i2cThere(0x53);
  report();

  oled.setTextWrap(false);
  loadSettings();
  loadLocal();
  if (local && marksText().empty()) endLocal(false);     // nothing in it to go back to
  else if (local) screen = MAIN;                        // straight back into it: New session is Finish in the menu

  NimBLEDevice::init(clickerName());
  NimBLEDevice::setMTU(247);
  server = NimBLEDevice::createServer();
  server->setCallbacks(new ServerCB());

  NimBLEService* svc = server->createService(NUS_SERVICE);
  txChar = svc->createCharacteristic(NUS_TX, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* rx = svc->createCharacteristic(
      NUS_RX, NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR);
  rx->setCallbacks(new RxCB());
  server->start();

  setAdvert();

  lastInput = millis();
  draw();
}

void loop() {
  static bool wasConnected = false;
  if (wasConnected && !connected) unlink();
  wasConnected = connected;

  pollRx();
  pollPair();
  pollTx();
  pollTimer();
  pollTag();
  pollShare();
  pollLive();
  pollList();
  pollDoing();       // after the session it ends has gone

  pollLock();
  pollBattery();
  while (Serial.available()) typed(Serial.read());

  // Dial turns
  int32_t steps;
  portENTER_CRITICAL(&encMux);
  steps = encSteps;
  encSteps = 0;
  portEXIT_CRITICAL(&encMux);
  if (DIAL_REVERSE) steps = -steps;

  // Ignore turns while pressing (and just after), so a press can't nudge the choice
  bool ignoreTurns = locked || btnDown || (millis() - btnChangeAt < 150) || millis() < WAKE_TURN_MS;   // the turn that woke it
  if (steps != 0 && !ignoreTurns) {
    int dir = steps > 0 ? 1 : -1;
    markHeld();
    for (int i = 0; i < abs(steps); i++) onStep(dir);
    lastInput = millis();
    dirty = true;
  }

  if (!locked) pollButton();
  pollButtons();
  if (locked) { pressActive = false; btnArmed = false; btnDown = digitalRead(PIN_SW) == LOW; }
  else if (!btnDown) btnArmed = true;

  if (screen == UPDATE) pollUpdate();
  if (millis() > 5000) markGood();

  // Menus close themselves if left alone, but for a timer being set
  uint32_t menuMs = screen == TEST ? TEST_TIMEOUT_MS : screen == UPDATE || screen == NAMING ? UPDATE_TIMEOUT_MS : MENU_TIMEOUT_MS;
  if (screen != MAIN && screen != RESUME && timerApp == NO_APP && millis() - lastInput > menuMs) {
    closeMenus();
    dirty = true;
  }

  // Auto power-off
  if (Serial.isPlugged()) {}     // asleep, its USB port goes and it can't be flashed
  else
  if (AUTO_OFF_MIN > 0 && millis() - lastInput > (uint32_t)AUTO_OFF_MIN * 60000UL) {
    powerOff();
  }

  // Redraw now and then, to clear messages
  static uint32_t lastTick = 0;
  if (millis() - lastTick >= 500) { lastTick = millis(); dirty = true; }

  if (markAnimating()) dirty = true;
  if (dirty) { dirty = false; draw(); }
  delay(2);
}
