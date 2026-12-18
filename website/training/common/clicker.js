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
   a link off its NFC tag - see sessionFromClicker().

   The app gives `app.clickerKey`, for the setting under the cog, and optionally
   `app.clickerName(key, shown)`, the text for a tile the watch shows in colour.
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
function clickerText(key, shown){
    let text = app.clickerName ? app.clickerName(key, shown) : shown;
    return String(text).replace(/[^\x20-\x7e]/g, "");
}

// The watch's state, each tile as [key, text, count or ticked] in place of its colours
function clickerState(){
    let state = Object.assign({ "t" : "state" }, app.watch.state(), clickerHas());
    delete state.h;   // the heart rate is the watch's
    if(trackingFalls()){ state.f = 1; }
    state.a = location.pathname.split("/")[2];
    if(state.L){
        state.L = state.L.map(ladder => ({ "k" : ladder.k, "n" : clickerText(null, ladder.n),
            "r" : ladder.r.map(row => [row[0], clickerText(row[0], row[1]), row[2]]) }));
    }
    if(state.P){
        state.P = state.P.map(panel => panel.map(route => [route[0], clickerText(route[0], route[1]), route[2]]));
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
   The marks are joined by -, each t, b (flash) or f (fall) and the climb: tV3-fV3-bV4 */
var clickerMarks = { "t" : "tick", "b" : "flash", "f" : "fall" };

function sessionFromClicker(){
    let match = /^#clicker=([0-9a-f]{1,8})\.(\d{1,10})\.(\d{1,5})\.(\d{1,5})\.([\w+-]*)$/.exec(location.hash.replace(/%2B/gi, "+"));
    if(match === null){ return; }
    history.replaceState(history.state, "", location.pathname + location.search);
    let id = match[1];
    // the tag keeps it till the next, so it can be tapped again
    if(getLog(app.logKey).some(entry => entry.clicker === id) || (session !== null && session.clicker === id)){
        toast("Already in your log");
        return;
    }
    if(session !== null && (session.editing || sessionHasAnything(session))){
        toast("Finish this session first");
        return;
    }
    let length = Number(match[3]) * 60000;
    let start = Number(match[2]) * 1000;
    let dated = start > 0;
    if(!dated){ start = Date.now() - Number(match[4]) * 60000 - length; }
    let entry = { "climbs" : [] };
    let falls = {}, ascents = {};
    let styled = trackingFalls();
    match[5].split("-").forEach(mark => {
        let style = clickerMarks[mark[0]];
        let climb = mark.slice(1);
        let list = "climbs";
        if(app.ladders){
            let ladder = ladderOf(climb);
            if(ladder === undefined){ return; }
            list = app.ladders[ladder].list;
        } else {
            climb = Number(climb);
            if(!app.clickerRoutes().includes(climb)){ return; }
        }
        if(style === undefined){ return; }
        (ascents[climb] = ascents[climb] || []).push(style);
        if(style === "fall"){ falls[climb] = (falls[climb] || 0) + 1; }
        else { (entry[list] = entry[list] || []).push(climb); }
        if(style !== "tick"){ styled = true; }
    });
    if(Object.keys(ascents).length === 0){ return; }
    session = Object.assign({
        // the same on any device it is opened on, where the clicker had the time
        "id" : dated ? start + parseInt(id, 16) % 1000 : Date.now(),
        "date" : new Date(start).toISOString().slice(0, 10), "rating" : 0, "comment" : "", "title" : "", "editing" : false,
        "start" : start, "finish" : start + length, "clicker" : id
    }, app.fromEntry(entry), { "falls" : falls, "ascents" : styled ? ascents : {} });
    openSession();
    openSavePanel();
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
