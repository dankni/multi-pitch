/* A plain lap timer. The clock is worked out from the time of day rather than by
   counting ticks, so a backgrounded tab or a slow phone can't make it drift:
   session.startedAt is when the current run began (null when paused) and
   session.banked is every run before it added up.

   What is on screen follows body[data-state] - idle, running, paused or saving -
   and data-missing while a missing session is typed in (see style.css).

   With a boulder grade set under the cog, each lap is logged as a boulder of that
   grade, which the progress page charts with the gym session's. */

var app = {
    "logKey" : "lapTimerLog",
    "currentKey" : "lapTimerCurrent",
    "watchKey" : "lapTimerWatch",
    // On the watch (common/watch.js): the clock and laps, and a lap from it
    "watch" : {
        "state" : () => ({ "m" : "lap", "s" : document.body.dataset.state, "e" : elapsed(),
                           "n" : session === null ? 0 : session.laps, "g" : session === null ? "" : session.grade || "",
                           "id" : session === null ? undefined : session.id }),
        "receive" : message => { if(message.t === "lap"){ recordLap(); } },
        "active" : () => session !== null
    },
    // for the summary at FINISH (common/summary.js), as saveSession() saves it
    "summaryEntry" : () => ({ "laps" : session.laps, "grade" : session.grade || undefined })
};

var gradeKey = "lapTimerGrade";
var boulderGrades = Array.from({ "length" : 11 }, (_, number) => "V" + number);   // V0 to V10

var ticker = null;
var saving = false;

/* The boulder grade: "" for none */

function chosenGrade(){
    let saved = localStorage.getItem(gradeKey);
    return boulderGrades.includes(saved) ? saved : "";
}

function drawGradePicker(){
    let chosen = chosenGrade();
    document.getElementById("gradePicker").innerHTML = ["", ...boulderGrades].map(grade =>
        `<input type="radio" name="lapGrade" class="nice-radios" id="grade-${grade || "none"}" value="${grade}"${grade === chosen ? " checked" : ""} data-change="setGrade" />
        <label for="grade-${grade || "none"}">${grade || "None"}</label>`).join("");
}

// A session under way takes the change too - the grade is what this circuit is
function setGrade(input){
    localStorage.setItem(gradeKey, input.value);
    if(session !== null){
        session.grade = input.value;
        keepSession();
    }
    drawAll();
}

function isRunning(){
    return session !== null && session.startedAt !== null;
}

function elapsed(){
    if(session === null){ return 0; }
    return session.banked + (session.startedAt === null ? 0 : Date.now() - session.startedAt);
}

/* The clock */

function toggleTimer(){
    isRunning() ? pauseTimer() : startTimer();
}

function startTimer(){
    if(session === null){
        session = { "id" : Date.now(), "date" : today(), "banked" : 0, "startedAt" : null, "laps" : 0, "rating" : 0, "grade" : chosenGrade() };
        session.start = session.id;
    }
    session.startedAt = Date.now();
    delete session.missing;   // clocked from here on, not typed in
    requestWakeLock();
    keepSession();
    openHeart();   // common/heartrate.js
    disarmReset();
    startTicking();
    drawAll();
}

function pauseTimer(){
    if(!isRunning()){ return; }
    session.banked = elapsed();
    session.startedAt = null;
    keepSession();
    stopTicking();
    drawAll();
}

// More often than once a second, so the display never sits a second behind
function startTicking(){
    if(ticker === null){ ticker = setInterval(drawTime, 250); }
}

function stopTicking(){
    clearInterval(ticker);
    ticker = null;
    drawTime();
}

function recordLap(){
    if(!isRunning()){ return; }
    session.laps = session.laps + 1;
    noteRecent((session.grade ? session.grade + " lap " : "Lap ") + session.laps + " tapped");
    heartTick(session.laps, "Lap " + session.laps);
    keepSession();
    flash(document.getElementById("lapButton"));
    drawAll();
}

function resetTimer(){
    confirmReset("reset", session !== null && (elapsed() > 0 || session.laps > 0), () => {
        unstoreSession();
        clearSession();
    });
}

function clearSession(){
    stopTicking();
    session = null;
    saving = false;
    closeSummary();
    forgetHeart();
    keepSession();
    releaseWakeLock();
    disarmReset();
    resetSavePanel();
    drawAll();
}

/* A missing session: one that happened but never went through the timer. It is
   an ordinary paused session with the time and laps typed in, saved the usual way. */

function addMissingSession(){
    if(session !== null){ return; }
    session = { "id" : Date.now(), "date" : today(), "banked" : 0, "startedAt" : null, "laps" : 0, "rating" : 0,
        "grade" : chosenGrade(), "missing" : true };
    keepSession();
    drawMissingFields();
    hideAbout();
    openSavePanel();
}

function drawMissingFields(){
    document.getElementById("missingDate").value = session.date;
    document.getElementById("missingDate").max = today();
    document.getElementById("missingMinutes").value = Math.floor(session.banked / 60000);
    document.getElementById("missingLaps").value = session.laps;
}

function setMissing(){
    if(session === null || !session.missing){ return; }
    let number = id => Math.max(0, Math.floor(Number(document.getElementById(id).value) || 0));
    let date = document.getElementById("missingDate").value;
    if(date){ session.date = date; }
    session.banked = number("missingMinutes") * 60 * 1000;   // minutes only - an hour is typed as 60
    session.laps = number("missingLaps");
    keepSession();
    drawAll();
}

/* Saving */

function openSavePanel(){
    pauseTimer();
    saving = true;
    drawAll();
    // on FINISH, not for one being typed in - see common/records.js
    if(!session.missing){
        session.finish = Date.now();
        keepSession();
        cheerLongest(app.logKey, session.laps, entry => entry.laps);
    }
    // one being typed in is saved below its fields, with nothing to sum up
    if(session.missing){ document.getElementById("endingDiv").scrollIntoView({ "behavior" : "smooth", "block" : "end" }); }
    else { openSummary(); }
}

// back from the summary, paused
function resumeSession(){
    saving = false;
    drawAll();
}

var logView = {
    "key" : app.logKey,
    "describe" : entry => ({
        "title" : plural(entry.laps, "lap") + (entry.grade ? " of " + entry.grade : ""),
        "detail" : `${formatClock(entry.total / 1000)} on the clock`
    }),
    "stats" : log => {
        let laps = log.reduce((total, entry) => total + entry.laps, 0);
        let time = log.reduce((total, entry) => total + entry.total, 0);
        return `${sessionCount(log)} · ${laps} laps · ${formatClock(time / 1000)} on the clock`;
    }
};

// on FINISH, and again as the summary changes it
function storeSession(){
    saveToLog(app.logKey, {
        // a missing session takes its place in the log by the day it was done
        "id" : session.missing ? Date.parse(session.date) + Date.now() % 86400000 : session.id,
        "date" : session.date,
        "total" : elapsed(),
        "laps" : session.laps,
        "grade" : session.grade || undefined,   // left out with none
        "start" : session.missing ? undefined : session.start,
        "finish" : session.missing ? undefined : session.finish,
        "rating" : session.rating,
        "comment" : sessionComment,
        "title" : titleToSave()
    });
}

function saveSession(){
    let typedIn = session.missing;   // saved with no summary
    storeSession();
    clearSession();
    drawSessionLog(logView);
    openInfoBox();
    if(typedIn){ keepNoteToast(); }
}

/* Drawing */

function drawTime(){
    showElapsed(elapsed() / 1000);
}

function drawAll(){
    let running = isRunning();
    let started = session !== null;
    showState(!started ? "idle" : saving ? "saving" : running ? "running" : "paused");
    document.body.toggleAttribute("data-missing", started && session.missing === true);
    drawTime();
    document.getElementById("lapCount").innerText = started ? session.laps : 0;
    let grade = started ? session.grade : chosenGrade();
    document.getElementById("lapLabel").innerText = grade ? grade + " laps" : "Laps";
    document.getElementById("primaryButton").innerHTML = running
        ? '<i class="demo-icon icon-pause"></i>PAUSE'
        : `<i class="demo-icon icon-play"></i>${started ? "RESUME" : "START SESSION"}`;
    // LAP greys out while paused rather than going, or FINISH would slide into its place
    document.getElementById("lapButton").disabled = !running;
    document.getElementById("finishButton").disabled = saving;
    drawRecent();
    if(app.onState){ app.onState(); }
}

// Space to lap and Escape to pause, when no button or field has the key
document.addEventListener("keydown", event => {
    if(isOpen("about") || event.target.tagName === "BUTTON" || event.target.tagName === "INPUT"){ return; }
    if(event.code === "Space" && isRunning()){
        event.preventDefault();
        recordLap();
    }
    if(event.code === "Escape" && isRunning()){
        pauseTimer();
    }
});

document.addEventListener("DOMContentLoaded", () => {
    drawGradePicker();
    if(restoreSession()){
        openHeart();
        if(isRunning()){
            requestWakeLock();
            startTicking();
        }
        setStar(session.rating);
        openInjuryScores(app.logKey, session.id, session.date, session.injuryScores);
        if(session.missing){
            drawMissingFields();
            openSavePanel();
        }
    }
    drawAll();
    drawSessionLog(logView);
});
