/* A Bluetooth clicker: a dial and an OLED (an ESP32-C3, hardware/clicker),
   over the Nordic UART service, a line of JSON each way. Beside the watch
   (common/watch.js), not in place of it: it shows what the app gives the watch,
   app.watch.state(), as text, and what it sends back goes to app.watch.receive()
   the same way - add, undo, tab, harder, tick and finish, numbered q from 0 each
   session and kept on the clicker till the page says, as ev in hi and each state,
   the first it has yet to have. No heart rate or altitude.
   With Track Falls or Ascent Style on, the state has f:1 and its Flash and Fall
   buttons send add or tick with s:"flash", fall, and undo with s:"fall".
   The state's `a` is the app's page, for the clicker to keep its ladders or routes
   by, and hi's `now` sets its clock. A session it logs with no phone comes back as
   a link off its NFC tag, or as a `session` message as it connects, to whichever
   of these apps is open - see sessionFromClicker(). One still under way comes
   with live:1 as it changes, and is kept in the log as it stands (live: true)
   till its finish opens it - see clickerLive().

   The app gives `app.clickerKey`, for the setting under the cog. Gym and Outside only.
   The page gives an empty #clickerBar and #clickerSetting, filled here.
   Chrome and Edge, not iOS. */

var clickerLink = (function(){
    const service = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
    const rxPoint = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";   // to the clicker
    const txPoint = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";   // from it
    const piece = 128;   // longer writes the browser splits up itself

    let device = null;
    let rx = null;
    let writing = Promise.resolve();
    let heard = "";
    let leaving = false;

    const self = {
        "supported" : Boolean(navigator.bluetooth),
        "status" : "off",    // off, connecting or connected
        "connected" : false,
        "name" : "",
        "error" : "",
        "onMessage" : () => {},
        "onChange" : () => {},
        "onDrop" : () => {},
        connect,
        reconnect,
        disconnect,
        send,
        "idle" : () => writing
    };

    function setStatus(status){
        self.status = status;
        self.connected = status === "connected";
        self.onChange();
    }

    function send(message){
        let bytes = new TextEncoder().encode(JSON.stringify(message) + "\n");
        writing = writing.then(async () => {
            for(let at = 0; at < bytes.length && rx !== null; at += piece){
                await rx.writeValue(bytes.slice(at, at + piece));
            }
        }).catch(err => console.log("Clicker:", err.message));
        return writing;
    }

    function received(event){
        heard += new TextDecoder().decode(event.target.value);
        let lines = heard.split("\n");
        heard = lines.pop();
        lines.forEach(line => {
            let message;
            try { message = JSON.parse(line); } catch(err){ return; }
            self.onMessage(message);
        });
    }

    function disconnected(){
        rx = null;
        heard = "";
        setStatus("off");
        if(!leaving){ self.onDrop(); }
        leaving = false;
    }

    async function open(){
        let server = await device.gatt.connect();
        let uart = await server.getPrimaryService(service);
        let tx = await uart.getCharacteristic(txPoint);
        rx = await uart.getCharacteristic(rxPoint);
        tx.addEventListener("characteristicvaluechanged", received);
        await tx.startNotifications();
        writing = Promise.resolve();
        setStatus("connected");
    }

    function failed(err){
        self.error = bluetoothError(err);
        rx = null;
        setStatus("off");
        console.log("Clicker:", err.message);
    }

    // From a tap: the browser won't show its device picker otherwise
    async function connect(){
        if(!self.supported || self.status !== "off"){ return; }
        self.error = "";
        setStatus("connecting");
        try {
            device = await navigator.bluetooth.requestDevice({ "filters" : [{ "namePrefix" : "Clicker" }], "optionalServices" : [service] });
            self.name = device.name || "Clicker";
            device.addEventListener("gattserverdisconnected", disconnected);
            await open();
        } catch(err){
            failed(err);
        }
    }

    // The clicker picked before, with no tap needed
    async function reconnect(){
        if(device === null || self.status !== "off"){ return; }
        setStatus("connecting");
        try { await open(); } catch(err){ failed(err); }
    }

    function disconnect(){
        if(device === null || !device.gatt || !device.gatt.connected){ return; }
        leaving = true;
        device.gatt.disconnect();
    }

    window.addEventListener("trainingleave", disconnect);

    return self;
})();

var clickerRetryWait = 10000;
var clickerReady = false;     // it has said hello
var clickerRetrying = false;
var clickerPush = null;
var clickerWasConnected = false;
var clickerNextKey = "clickerNext";

function clickerWanted(){
    return localStorage.getItem(app.clickerKey) === "true";
}

function toggleClicker(input){
    if(input.checked && !clickerLink.supported){
        input.checked = false;
        unsupportedToast("This browser can't connect to a clicker.");
    }
    localStorage.setItem(app.clickerKey, input.checked);
    // the tap on the switch is what lets the browser show its picker
    if(input.checked){ clickerLink.connect(); }
    else { disconnectClicker(); }
    drawClicker();
}

// the switch beside the status
function switchClicker(input){
    input.checked ? clickerLink.connect() : disconnectClicker();
}

function disconnectClicker(){
    clickerRetrying = false;
    // a connected one is redrawn once it has gone, or its switch would flick back on
    if(clickerLink.connected){ clickerLink.disconnect(); }
    else { drawClicker(); }
}

// the OLED's font is ASCII
function clickerText(shown){
    return String(shown).replace(/[^\x20-\x7e]/g, "");
}

// The watch's state, each tile as [key, text, count or ticked] in place of its colours
function clickerState(){
    let state = Object.assign({ "t" : "state" }, app.watch.state(), clickerHas());
    delete state.h;   // the heart rate is the watch's
    if(trackingFalls()){ state.f = 1; }
    state.a = location.pathname.split("/")[2];
    if(state.L){
        state.L = state.L.map(ladder => ({ "k" : ladder.k, "n" : clickerText(ladder.n),
            "r" : ladder.r.map(row => [row[0], clickerText(row[1]), row[2]]) }));
    }
    return state;
}

// Once whatever is being written has gone, so a run of changes is sent as one
function pushClicker(){
    if(!clickerReady || clickerPush !== null){ return; }
    clickerPush = clickerLink.idle().then(() => {
        clickerPush = null;
        return clickerLink.send(clickerState());
    });
}

function clickerNext(){
    let id = app.watch.state().id;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(clickerNextKey)); } catch(err){}
    return saved && saved.id === id ? saved.next : 0;
}

function setClickerNext(next){
    localStorage.setItem(clickerNextKey, JSON.stringify({ "id" : app.watch.state().id, "next" : next }));
}

function clickerHas(){
    let id = app.watch.state().id;
    return id === undefined ? {} : { "id" : id, "ev" : clickerNext() };
}

function sayHiToClicker(){
    return clickerLink.send(Object.assign({ "t" : "hi", "now" : Math.round(Date.now() / 1000) }, clickerHas()));
}

// A fall or a flash, as the waffle's; anything else is the app's
function clickerMark(message){
    let climb = message.g === undefined ? message.r : message.g;
    if(message.t === "fall"){ addFall(climb); }
    else if(message.t === "undo" && message.s === "fall"){ takeBackFall(climb); }
    else if(message.t === "undo" && sendStyles.includes(message.s)){ unsendInStyle(climb, message.s); }
    else if(sendStyles.includes(message.s) && (message.t === "add" || message.on)){ sendInStyle(climb, message.s); }
    else { return false; }
    return true;
}

function fromClicker(message){
    if(message.t === "hello"){
        clickerReady = true;
        drawClicker();
        return pushClicker();
    }
    if(message.t === "session"){ return sessionOverBluetooth(message); }
    // each acted on once and in order, a gap asked for again
    if(typeof message.q === "number"){
        let next = clickerNext();
        if(message.q < next){ return; }
        if(message.q > next){ return sayHiToClicker(); }
        setClickerNext(next + 1);
    }
    if(session === null || !clickerMark(message)){ app.watch.receive(message); }
    pushClicker();
}

document.addEventListener("visibilitychange", () => {
    if(document.visibilityState === "visible" && clickerReady && clickerLink.connected){ sayHiToClicker(); }
});

function retryClicker(){
    setTimeout(() => {
        if(clickerRetrying && app.watch.active() && clickerLink.status === "off"){ clickerLink.reconnect(); }
    }, clickerRetryWait);
}

function clickerChanged(){
    if(clickerLink.connected && !clickerWasConnected){
        clickerRetrying = false;
        sayHiToClicker();
    }
    clickerWasConnected = clickerLink.connected;
    if(clickerLink.status === "off"){
        clickerReady = false;
        if(clickerRetrying){ retryClicker(); }
    }
    drawClicker();
}

function clickerDropped(){
    if(!app.watch.active()){ return; }
    clickerRetrying = true;
    retryClicker();
    toast("The clicker disconnected");
    drawClicker();
}

function drawClickerMarkup(){
    document.getElementById("clickerBar").innerHTML = `
        <div class="watch-line">
            <label class="switch-label">
                <input type="checkbox" id="clickerSwitch" data-change="switchClicker" />
                <span class="label-content" id="clickerStatusText" role="status">Clicker not connected</span>
            </label>
        </div>`;
    document.getElementById("clickerSetting").innerHTML = `
        <label class="switch-label">
            <input type="checkbox" data-change="toggleClicker" id="useClicker"/>
            <span class="label-content">
                Bluetooth clicker <span class="switch-state"></span>
            </span>
        </label>
        <p class="device-tips" id="noBluetoothClicker" hidden>This browser can't connect to a clicker.</p>`;
}

var clickerWords = { "off" : "Clicker not connected", "connecting" : "Connecting to the clicker…", "connected" : "Clicker connected" };

function drawClicker(){
    let status = clickerLink.connected && !clickerReady ? "connecting" : clickerLink.status;
    let text = clickerWords[status];
    if(status === "off" && clickerRetrying){ text = "Clicker dropped out, trying again"; }
    else if(status === "off" && clickerLink.error !== ""){ text = "Couldn't connect: " + clickerLink.error; }
    document.getElementById("clickerBar").hidden = !clickerWanted() || !clickerLink.supported;
    document.getElementById("clickerStatusText").innerText = text;
    // on while connected or on the way to it
    document.getElementById("clickerSwitch").checked = clickerLink.status !== "off" || clickerRetrying;
    document.getElementById("noBluetoothClicker").hidden = clickerLink.supported || !clickerWanted();
}

/* A session logged on the clicker with no phone, opened as if just finished:
     #clicker=<its id>.<start in seconds, or 0>.<minutes long>.<minutes since>.<marks>
   With no start the clicker never had the time, so the finish is so long before now.
   The marks are joined by -, each t, b (flash) or f (fall) and the climb: tV3-fV3-bV4
   Tabata's are its own: see tabata/main.js. */
var clickerMarks = { "t" : "tick", "b" : "flash", "f" : "fall" };
var clickerReplaceKey = "clickerReplace";   // already asked, on the page before
var clickerReplaceText = "Replace the session in progress?";

function readClickerSession(code){
    let match = /^([0-9a-f]{1,8})\.(\d{1,10})\.(\d{1,5})\.(\d{1,5})\.([\w+-]*)$/.exec(code);
    if(match === null){ return null; }
    let id = match[1];
    let length = Number(match[3]) * 60000;
    let start = Number(match[2]) * 1000;
    let dated = start > 0;
    if(!dated){ start = Date.now() - Number(match[4]) * 60000 - length; }
    let entry = { "climbs" : [] };
    let falls = {}, ascents = {};
    let styled = trackingFalls();
    let marks = match[5].split("-").map(mark => ({ "style" : clickerMarks[mark[0]], "climb" : mark.slice(1) }));
    // a session's boulders are all V or all Font, so a mix of them is V
    let boulders = marks.filter(mark => boulderV(mark.climb) !== "");
    if(boulders.some(mark => fontBoulderOrder.includes(mark.climb)) && boulders.some(mark => vBoulderOrder.includes(mark.climb))){
        boulders.forEach(mark => { mark.climb = boulderV(mark.climb); });
    }
    marks.forEach(({ style, climb }) => {
        let ladder = ladderOf(climb);
        if(ladder === undefined){ return; }
        let list = app.ladders[ladder].list;
        if(style === undefined){ return; }
        (ascents[climb] = ascents[climb] || []).push(style);
        if(style === "fall"){ falls[climb] = (falls[climb] || 0) + 1; }
        else { (entry[list] = entry[list] || []).push(climb); }
        if(style !== "tick"){ styled = true; }
    });
    if(Object.keys(ascents).length === 0){ return null; }
    return Object.assign({
        // the same on any device it is opened on, where the clicker had the time
        "id" : dated ? start + parseInt(id, 16) % 1000 : Date.now(),
        "date" : new Date(start).toISOString().slice(0, 10), "rating" : 0, "comment" : "", "title" : "", "editing" : false,
        "start" : start, "finish" : start + length, "clicker" : id
    }, app.fromEntry(entry), { "falls" : falls, "ascents" : styled ? ascents : {} });
}

// a session with something in it, unless it is finished and so in the log
function sessionInTheWay(){
    if(session === null || !(session.editing || sessionHasAnything(session))){ return false; }
    return session.editing || document.body.dataset.state !== "saving";
}

function clickerMarkCount(from){
    return Object.values(app.toEntry(from)).flat().length + Object.values(from.falls || {}).reduce((sum, n) => sum + n, 0);
}

// `answer` is told whether it was taken, and again if that changes
function takeClickerSession(code, answer, already){
    let found = readClickerSession(code);
    if(found === null){ return answer(false); }
    let kept = getLog(app.logKey).find(entry => entry.clicker === found.clicker);
    // re-opened on the clicker since: longer, with more in it
    let reopened = kept !== undefined && kept.live !== true && app.timed
        && found.finish - found.start > kept.finish - kept.start && clickerMarkCount(found) > clickerMarkCount(app.fromEntry(kept));
    let live = kept !== undefined && (kept.live === true || reopened);
    let openHere = session !== null && session.clicker === found.clicker;
    // the clicker keeps it till the next, so it can come again
    if(!live && (kept || openHere)){
        already();
        return answer(true);
    }
    if(live){ Object.assign(found, { "id" : kept.id, "rating" : kept.rating || 0, "comment" : kept.comment || "", "title" : kept.title || "" }); }
    let open = () => {
        session = found;
        openSession();
        openSavePanel();
        answer(true);
    };
    let asked = sessionStorage.getItem(clickerReplaceKey) === found.clicker;
    sessionStorage.removeItem(clickerReplaceKey);
    if(!sessionInTheWay() || asked || (live && openHere)){ return open(); }
    answer(false);
    confirmToast(clickerReplaceText, "REPLACE", open);
}

// A session under way on the clicker, into the log as it stands, or out of it once it has nothing left
function clickerLive(code){
    let found = readClickerSession(code);
    let id = code.split(".")[0];
    let kept = getLog(app.logKey).find(entry => entry.clicker === id);
    if(kept !== undefined && kept.live !== true){ return true; }   // finished already
    if(found === null){
        if(kept !== undefined){
            setLog(app.logKey, getLog(app.logKey).filter(entry => entry.id !== kept.id));
            noteDeleted(app.logKey, kept.id);
        }
    } else {
        saveToLog(app.logKey, Object.assign({ "id" : kept ? kept.id : found.id, "date" : found.date }, timing(found), app.toEntry(found),
            { "falls" : fallsToSave(found), "ascents" : ascentsToSave(found), "rating" : kept ? kept.rating : 0,
              "comment" : kept ? kept.comment : "", "title" : kept ? kept.title : "", "clicker" : id, "live" : true }));
    }
    drawSessionLog();
    return true;
}

function sessionFromClicker(){
    let match = /^#clicker(live)?=(.+)$/.exec(location.hash.replace(/%2B/gi, "+"));
    if(match === null){ return; }
    history.replaceState(history.state, "", location.pathname + location.search);
    if(match[1]){ return clickerLive(match[2]); }
    takeClickerSession(match[2], () => {}, () => toast("Already in your log"));
}

// The apps the clicker has sessions for, and where each keeps its own
var clickerApps = {
    "boulder" : { "log" : "boulderLog", "current" : "boulderCurrent" },
    "trad" :    { "log" : "tradLog",    "current" : "tradCurrent" },
    "tabata" :  { "log" : "tabataLog" }
};

// one left running in another app, with a climb or a fall in it
function leftRunning(key){
    let left = null;
    try { left = JSON.parse(localStorage.getItem(key)); } catch(err){}
    return left !== null && typeof left === "object"
        && [left.climbs, left.sport, left.boulders, Object.keys(left.falls || {})].some(list => Array.isArray(list) && list.length > 0);
}

// As it connects, whichever app is open: on to the one the session is for
function sessionOverBluetooth(message){
    let code = String(message.c);
    let id = code.split(".")[0];
    let live = message.live === 1;
    let answer = ok => clickerLink.send(Object.assign({ "t" : "got", "id" : id, "ok" : ok ? 1 : 0 }, live ? { "v" : message.v } : {}));
    if(message.a === location.pathname.split("/")[2]){ return live ? answer(clickerLive(code)) : takeClickerSession(code, answer, () => {}); }
    let there = clickerApps[message.a];
    if(there === undefined){ return answer(false); }
    let kept = getLog(there.log).find(entry => entry.clicker === id);
    let longer = kept !== undefined && Number(code.split(".")[2]) * 60000 > kept.finish - kept.start;   // re-opened on the clicker
    if(kept !== undefined && kept.live !== true && !longer){ return answer(true); }   // finished already
    let go = () => answer(true).then(() => trainingGo("/training/" + message.a + "/#clicker" + (live ? "live" : "") + "=" + code));
    // one under way is never worth a question
    if(live){ return !there.current || !leftRunning(there.current) ? go() : answer(false); }
    if(!there.current || !leftRunning(there.current)){ return go(); }
    answer(false);
    confirmToast(clickerReplaceText, "REPLACE", () => {
        sessionStorage.setItem(clickerReplaceKey, id);
        go();
    });
}

window.addEventListener("hashchange", sessionFromClicker);   // tapped with the app already open

// after the watch's, which common/watch.js has set by now
var clickerKeptBefore = app.onKept;
app.onKept = () => { if(clickerKeptBefore){ clickerKeptBefore(); } pushClicker(); };
clickerLink.onMessage = fromClicker;
clickerLink.onChange = clickerChanged;
clickerLink.onDrop = clickerDropped;

document.addEventListener("DOMContentLoaded", () => {
    drawClickerMarkup();
    document.getElementById("useClicker").checked = clickerWanted();
    drawClicker();
    sessionFromClicker();
});
