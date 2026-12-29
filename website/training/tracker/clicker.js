/* The clicker over Bluetooth: a dial and an OLED (an ESP32, hardware/clicker), over
   the Nordic UART service, a line of JSON each way.

   One way: the clicker says what it is doing and the session on it, and all it is
   sent back is the time (hi) and what has arrived (got). Its messages go to
   onClicker(message) in tracker/main.js - see the protocol at the top of
   hardware/clicker/src/main.cpp. Chrome and Edge, not iOS. */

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

    // the page's globals have gone by the time it hears back
    window.addEventListener("trainingleave", () => {
        self.onMessage = self.onChange = self.onDrop = () => {};
        disconnect();
    });

    return self;
})();

var clickerRetryWait = 10000;
var clickerReady = false;     // it has said hello
var clickerRetrying = false;
var clickerWasConnected = false;

function switchClicker(input){
    if(input.checked && !clickerLink.supported){
        input.checked = false;
        unsupportedToast("This browser can't connect to a clicker.");
        return;
    }
    // the tap on the switch is what lets the browser show its picker
    if(input.checked){
        clickerLink.connect();
        return;
    }
    clickerRetrying = false;
    // a connected one is redrawn once it has gone, or its switch would flick back on
    if(clickerLink.connected){ clickerLink.disconnect(); }
    else { drawClicker(); }
}

function sayHiToClicker(){
    return clickerLink.send({ "t" : "hi", "now" : Math.round(Date.now() / 1000) });
}

document.addEventListener("visibilitychange", () => {
    if(document.visibilityState === "visible" && clickerReady && clickerLink.connected){ sayHiToClicker(); }
});

function retryClicker(){
    setTimeout(() => {
        if(clickerRetrying && clickerLink.status === "off"){ clickerLink.reconnect(); }
    }, clickerRetryWait);
}

clickerLink.onMessage = message => {
    if(message.t === "hello"){
        clickerReady = true;
        drawClicker();
    } else {
        onClicker(message);
    }
};

clickerLink.onChange = () => {
    if(clickerLink.connected && !clickerWasConnected){
        clickerRetrying = false;
        requestWakeLock();
        sayHiToClicker();
    }
    if(!clickerLink.connected && clickerWasConnected){
        releaseWakeLock();
        onClickerGone();
    }
    clickerWasConnected = clickerLink.connected;
    if(clickerLink.status === "off"){
        clickerReady = false;
        if(clickerRetrying){ retryClicker(); }
    }
    drawClicker();
};

clickerLink.onDrop = () => {
    clickerRetrying = true;
    retryClicker();
    toast("The clicker disconnected");
    drawClicker();
};

var clickerWords = { "off" : "Clicker not connected", "connecting" : "Connecting to the clicker…", "connected" : "Clicker connected" };

function drawClicker(){
    let status = clickerLink.connected && !clickerReady ? "connecting" : clickerLink.status;
    let text = clickerWords[status];
    if(status === "off" && clickerRetrying){ text = "Clicker dropped out, trying again"; }
    else if(status === "off" && clickerLink.error){ text = "Couldn't connect: " + clickerLink.error; }
    document.getElementById("clickerStatusText").innerText = text;
    // on while connected or on the way to it
    document.getElementById("clickerSwitch").checked = clickerLink.status !== "off" || clickerRetrying;
}

document.addEventListener("DOMContentLoaded", drawClicker);
