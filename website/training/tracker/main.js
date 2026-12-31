/* The Tracker: what is on the clicker (hardware/clicker). Over Bluetooth it follows the
   session under way and lists those kept there, to import or remove; a finished one comes that way or off the clicker's
   NFC tag, as a link:
     /training/tracker/#boulder=<its id>.<start in seconds, or 0>.<minutes long>.<minutes since>.<marks>
   With no start the clicker never had the time, so the finish is so long before now.
   One too long for the tag comes in parts, a tap each and in any order, with
   p<part>-<parts>-<marks in all>. before its marks.
   Marks are joined by -, each t, b (flash), d (dog) or f (fall) and the climb: tV3-fV3-bV4.
   Tabata's are w60-r60-n20-l2340-g6a: work, rest, reps done, seconds it ran, and
   the grade, if it had one.

   The last session seen is kept under trackerSession, live or finished. A finished
   one is saved to the log of the app it is for, its clicker id kept as `clicker` so
   it is only there once, and can then go out as a CSV. */

var trackerKey = "trackerSession";
var trackerPartsKey = "trackerParts";   // those here so far - see takePart()
var trackerClearedKey = "trackerCleared";   // the one last cleared, which the clicker still sends as it connects
var trackerApps = {
    "boulder" : { "name" : "Gym",     "log" : "boulderLog", "falls" : "boulderTrackFalls" },
    "trad" :    { "name" : "Outside", "log" : "tradLog",    "falls" : "tradTrackFalls" },
    "tabata" :  { "name" : "Tabata",  "log" : "tabataLog" }
};
var trackerStyles = { "t" : "tick", "b" : "flash", "d" : "dog", "f" : "fall" };
var trackerKinds = { "boulder" : "Bouldering", "sport" : "Sport", "trad" : "Trad" };

/* { a : the app, c : the code above, at : when it came, live, saved : its trackerMark()
   when last saved to a log, notes : { rating, comment, title } put in since,
   picked : imported from the list, so kept up till saved or discarded } */
var tracked = null;
var clickerDoing = "";   // the app open on the clicker while connected, or "timer"
var clickerLive = null;   // the session under way there, { a, c }
var clickerKept = null;   // those kept there while connected, as its list has them
var clickerStorage = null;   // { used, room : bytes, max : sessions }, from firmware 1.6 on
var trackerWidth = 0;    // what the charts were drawn at

function keepTracked(){
    try { saveCurrent(trackerKey, tracked); } catch(err){}   // storage full: still on screen
}

function climbKind(climb){
    return boulderV(climb) !== "" ? "boulder" : tradLadder.includes(climb) ? "trad" : gymSportOrder.includes(climb) ? "sport" : "";
}

// Its id, times and what was marked in order, or null if it can't be read
function readTracked(from){
    let match = /^([0-9a-f]{1,8})\.(\d{1,10})\.(\d{1,5})\.(\d{1,5})\.([\w+-]*)$/.exec(from.c);
    if(match === null || !Object.hasOwn(trackerApps, from.a)){ return null; }
    let length = Number(match[3]) * 60000;
    let dated = Number(match[2]) > 0;
    let start = dated ? Number(match[2]) * 1000 : from.at - Number(match[4]) * 60000 - length;
    let read = { "clicker" : match[1], "start" : start, "finish" : start + length,
        // the same on any device it is opened on, where the clicker had the time
        "id" : dated ? start + parseInt(match[1], 16) % 1000 : from.at, "date" : new Date(start).toISOString().slice(0, 10) };
    if(from.a === "tabata"){
        let set = /^w(\d{1,3})-r(\d{1,3})-n(\d{1,2})-l(\d{1,5})(?:-g(\w{1,4}\+?))?$/.exec(match[5]);
        if(set === null){ return null; }
        let [work, rest, reps, seconds] = set.slice(1, 5).map(Number);
        return Object.assign(read, { "tabata" : { "work" : work, "rest" : rest, "reps" : reps, "seconds" : seconds, "grade" : set[5] } });
    }
    let kinds = from.a === "trad" ? ["boulder", "sport", "trad"] : ["boulder", "sport"];
    read.marks = match[5].split("-").map(mark => ({ "style" : trackerStyles[mark[0]], "climb" : mark.slice(1), "kind" : climbKind(mark.slice(1)) }))
        .filter(mark => mark.style !== undefined && kinds.includes(mark.kind));
    // a session's boulders are all V or all Font, so a mix of them is V
    let boulders = read.marks.filter(mark => mark.kind === "boulder");
    if(boulders.some(mark => fontBoulderOrder.includes(mark.climb)) && boulders.some(mark => vBoulderOrder.includes(mark.climb))){
        boulders.forEach(mark => { mark.climb = boulderV(mark.climb); });
    }
    return read.marks.length > 0 || from.live ? read : null;
}

// As the app it is for would log it
function trackedEntry(from, read){
    let entry = { "id" : read.id, "date" : read.date, "rating" : 0, "comment" : "", "clicker" : read.clicker };
    if(read.tabata){ return Object.assign(entry, read.tabata, { "kind" : read.tabata.grade ? "Climbing" : "Other" }); }
    let sent = kind => read.marks.filter(mark => mark.kind === kind && mark.style !== "fall").map(mark => mark.climb);
    let some = list => list.length > 0 ? list : undefined;
    let falls = {}, ascents = {};
    read.marks.forEach(({ style, climb }) => {
        (ascents[climb] = ascents[climb] || []).push(style);
        if(style === "fall"){ falls[climb] = (falls[climb] || 0) + 1; }
    });
    let styled = localStorage.getItem(trackerApps[from.a].falls) === "true" || read.marks.some(mark => mark.style !== "tick");
    return Object.assign(entry, sessionTiming(read),
        from.a === "trad" ? { "climbs" : sent("trad"), "sport" : some(sent("sport")), "boulders" : some(sent("boulder")) }
            : { "climbs" : sent("boulder"), "sport" : sent("sport") },
        { "falls" : Object.keys(falls).length > 0 ? falls : undefined, "ascents" : styled ? ascents : undefined });
}

function loggedEntry(from, read){
    return getLog(trackerApps[from.a].log).find(entry => entry.clicker === read.clicker);
}

// changes as a session is added to, but not with the time since it finished
function trackerMark(code){
    let parts = code.split(".");
    return parts[2] + "." + parts.slice(4).join(".");
}

function markTotal(entry){
    return [entry.climbs, entry.sport, entry.boulders].reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0)
        + Object.values(entry.falls || {}).reduce((sum, count) => sum + Number(count), 0);
}

// In its app's log as it is now: not deleted there, nor re-opened on the clicker since
function isLogged(from, read){
    let kept = loggedEntry(from, read);
    if(kept === undefined || kept.live === true){ return false; }   // live: saved part way by v185.29 or before
    if(from.saved !== undefined){ return from.saved === trackerMark(from.c); }
    // saved before this app, or on another device
    return hasAll(kept, read, read.tabata ? 0 : read.marks.length);
}

// The logged one is all of it, not from before it was re-opened on the clicker
function hasAll(kept, read, marks){
    return Boolean(read.tabata) || !(read.finish - read.start > kept.finish - kept.start && marks > markTotal(kept));
}

// false if it can't be read
function takeTracked(a, c, live, at = Date.now()){
    let next = { "a" : a, "c" : c, "at" : at, "live" : live };
    let read = readTracked(next);
    if(read === null){ return false; }
    if(!live){ localStorage.removeItem(trackerPartsKey); }
    let same = tracked !== null && tracked.c.split(".")[0] === read.clicker;
    if(same){
        let undated = code => code.split(".")[1] === "0";
        // the same again: as it was, or an undated one's times would move with each
        if(!live && !tracked.live && trackerMark(tracked.c) === trackerMark(c) && undated(tracked.c) === undated(c)){
            drawTracked();
            return true;
        }
        next.saved = tracked.saved;
        next.notes = tracked.notes;
    }
    tracked = next;
    keepTracked();
    if(!same){ showNotes(); }
    drawTracked();
    return true;
}

/* ================= In parts ================= */

// { key, a, head : the code up to its marks, at : when the first came, count, marks : { part : its marks } }
function trackerParts(){
    try { return JSON.parse(localStorage.getItem(trackerPartsKey)); } catch(err){ return null; }
}

// false if it isn't a part. Kept in storage, as each tap can open a tab of its own
function takePart(a, c){
    let match = /^(([0-9a-f]{1,8})\.(\d{1,10})\.(\d{1,5})\.\d{1,5})\.p(\d{1,2})-(\d{1,2})-(\d{1,4})\.([\w+-]+)$/.exec(c);
    if(match === null){ return false; }
    let [, head, id, start, minutes, part, count, total, marks] = match;
    if(Number(part) < 1 || Number(part) > Number(count) || readTracked({ "a" : a, "c" : head + "." + marks, "at" : Date.now() }) === null){ return true; }

    // all here already
    let had = tracked !== null && !tracked.live && tracked.a === a ? tracked.c.split(".") : [];
    if(had[0] === id && had[2] === minutes && had[4].split("-").length === Number(total)){
        localStorage.removeItem(trackerPartsKey);
        drawTracked();
        return true;
    }
    let key = [a, id, minutes, count, total].join(".");
    let parts = trackerParts();
    if(parts === null || parts.key !== key){ parts = { "key" : key, "a" : a, "head" : head, "at" : Date.now(), "count" : Number(count), "marks" : {} }; }
    if(start !== "0"){ parts.head = head; }   // given the time since the first
    parts.marks[Number(part)] = marks;
    if(Object.keys(parts.marks).length === parts.count){
        takeTracked(a, parts.head + "." + Object.values(parts.marks).join("-"), false, parts.at);   // whole number keys come in order
        return true;
    }
    try { localStorage.setItem(trackerPartsKey, JSON.stringify(parts)); } catch(err){}
    drawTracked();
    return true;
}

// The parts so far
function discardTracked(){
    confirmReset("discardTracked", true, () => {
        localStorage.removeItem(trackerPartsKey);
        drawTracked();
    });
}

function clearedMark(c){
    return c.split(".")[0] + " " + trackerMark(c);
}

// Off this screen only: the log and the clicker keep theirs
function clearTracked(){
    let from = tracked;
    let clear = () => {
        if(tracked !== from){ return; }   // another took its place while it asked
        // one still under way is to show again as it connects, and once finished
        if(!from.live){ try { localStorage.setItem(trackerClearedKey, clearedMark(from.c)); } catch(err){} }
        tracked = null;
        keepTracked();
        if(clickerLive !== null){ takeTracked(clickerLive.a, clickerLive.c, true); }
        drawTracked();
        window.scrollTo(0, 0);
    };
    if(isLogged(from, readTracked(from))){ clear(); }
    else { confirmToast("Clear this session? It hasn't been imported.", "CLEAR", clear); }
}

function drawParts(parts){
    let read = readTracked({ "a" : parts.a, "c" : parts.head + "." + Object.values(parts.marks)[0], "at" : parts.at });
    let next = 1;
    while(parts.marks[next] !== undefined){ next++; }
    document.getElementById("trackedName").innerText = trackerApps[parts.a].name;
    document.getElementById("trackedWhen").innerText = joinDetail([logDate(read.date), clockTime(read.start), sessionLength(sessionTiming(read))]);
    document.getElementById("trackedParts").innerText = Object.keys(parts.marks).length + " of " + parts.count + " parts · " + next + " next";
}

/* ================= From the clicker ================= */

function answerClicker(ok, more){
    return clickerLink.send(Object.assign({ "t" : "got", "id" : tracked.c.split(".")[0], "ok" : ok ? 1 : 0 }, more));
}

function onClicker(message){
    if(message.t === "session"){
        let live = message.live === 1;
        let c = String(message.c);
        if(live){ clickerLive = { "a" : message.a, "c" : c }; }
        if(message.past === 1){
            if(takeTracked(message.a, c, false)){
                tracked.picked = true;
                keepTracked();
                drawTracked();
                window.scrollTo(0, 0);
            }
            return;
        }
        if(!live && localStorage.getItem(trackerClearedKey) === clearedMark(c)){
            let from = { "a" : message.a, "c" : c, "at" : Date.now() };
            let read = readTracked(from);
            clickerLink.send({ "t" : "got", "id" : c.split(".")[0], "ok" : read !== null && isLogged(from, read) ? 1 : 0 });
            return;
        }
        if(isPicked()){
            clickerLink.send(Object.assign({ "t" : "got", "id" : c.split(".")[0], "ok" : live ? 1 : 0 }, live ? { "v" : message.v } : {}));
            return;
        }
        if(!takeTracked(message.a, c, live)){
            clickerLink.send({ "t" : "got", "id" : c.split(".")[0], "ok" : 0 });
        } else if(live){
            answerClicker(true, { "v" : message.v });
        } else {
            // 1 only once it is in a log, which is when the clicker stops asking before replacing it
            answerClicker(isLogged(tracked, readTracked(tracked)));
        }
    } else if(message.t === "doing"){
        clickerDoing = String(message.a);
        if(clickerLive !== null && clickerLive.a !== clickerDoing){ clickerLive = null; }
        // discarded there
        if(tracked !== null && tracked.live && tracked.a !== clickerDoing){
            tracked = null;
            keepTracked();
        }
        drawTracked();
    } else if(message.t === "list" && Array.isArray(message.s)){
        clickerKept = message.s.map(({ a, c, n, f }) => ({ "a" : a, "c" : String(c), "at" : Date.now(), "live" : true, "sends" : logCount(n), "falls" : logCount(f) }))
            .filter(kept => readTracked(kept) !== null);
        clickerStorage = [message.used, message.room, message.max].every(Number.isFinite) && message.used + message.room > 0
            ? { "used" : message.used, "room" : message.room, "max" : message.max } : null;
        drawKept();
    }
}

function onClickerGone(){
    clickerDoing = "";
    clickerLive = null;
    clickerKept = null;
    clickerStorage = null;
    drawTracked();
    drawKept();
}

/* ================= Those kept on the clicker ================= */

// One from the list, not saved yet: nothing else from the clicker takes its place
function isPicked(){
    return tracked !== null && tracked.picked === true && !isLogged(tracked, readTracked(tracked));
}

function drawKept(){
    let holder = document.getElementById("clickerKept");
    holder.hidden = clickerKept === null || (clickerKept.length === 0 && clickerStorage === null);
    if(holder.hidden){ return; }
    drawStorage();
    document.getElementById("clickerList").innerHTML = '<div class="log-list">' + clickerKept.map(kept => {
        let read = readTracked(kept);
        let logged = loggedEntry(kept, read);
        let imported = logged !== undefined && logged.live !== true && hasAll(logged, read, kept.sends + kept.falls);
        let title = logged !== undefined && typeof logged.title === "string" ? logged.title.slice(0, titleLimit) : "";
        let done = read.tabata ? plural(read.tabata.reps, "rep") : joinDetail([plural(kept.sends, "climb"), kept.falls > 0 ? plural(kept.falls, "fall") : ""]);
        let length = sessionLength(read.tabata ? { "minutes" : Math.round(read.tabata.seconds / 60) } : sessionTiming(read));
        return logEntry({
            "date" : read.date,
            "icon" : appIcon(kept.a, "log-app-icon"),
            "name" : title || trackerApps[kept.a].name,
            "titled" : title !== "",
            "summary" : escapeHtml(joinDetail([done, clockTime(read.start), length])),
            // in the face's place, so there is nothing to unfold
            "face" : '<span class="log-buttons">' + (imported ? '<span class="kept-imported"><i class="demo-icon icon-ok" aria-hidden="true"></i>Imported</span>'
                    : `<button type="button" class="quiet" data-action="importKept" data-id="${read.clicker}" aria-label="Import session ${logDate(read.date)}">IMPORT</button>`)
                + `<button type="button" class="icon-button demo-icon icon-trash" data-action="removeKept" data-id="${read.clicker}" aria-label="Remove session ${logDate(read.date)}"></button></span>`
        });
    }).join("") + "</div>";
}

function drawStorage(){
    let holder = document.getElementById("clickerStorage");
    holder.hidden = clickerStorage === null;
    if(holder.hidden){ return; }
    let { used, room, max } = clickerStorage;
    let share = Math.round(used / (used + room) * 100);
    let kb = bytes => Math.round(bytes / 1024) + " KB";
    holder.innerHTML = `<div class="storage-bar" role="progressbar" aria-label="Storage used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${share}"><span style="width: ${share}%"></span></div>
        <p class="storage-figures"><span>${kb(used)} used</span><span>${clickerKept.length} of ${max} sessions</span><span>${kb(room)} left</span></p>`;
}

function importKept(button){
    clickerLink.send({ "t" : "get", "id" : button.dataset.id });
}

function removeKept(button){
    let id = button.dataset.id;
    let read = readTracked(clickerKept.find(kept => kept.c.startsWith(id + ".")));
    confirmToast("Remove the session from " + logDate(read.date) + " from the clicker?", "REMOVE", () => clickerLink.send({ "t" : "remove", "id" : id }));
}

function trackedFromLink(){
    let match = /^#([a-z]+)=(.+)$/.exec(location.hash.replace(/%2B/gi, "+"));
    if(match === null){ return; }
    history.replaceState(history.state, "", location.pathname + location.search);
    if(!takePart(match[1], match[2])){ takeTracked(match[1], match[2], false); }
}
window.addEventListener("hashchange", trackedFromLink);   // tapped with the app already open

/* ================= On screen =================
   body[data-state] is idle, live, timer, parts or finished, with data-logged once it is in a log */

function drawTracked(){
    let read = tracked === null ? null : readTracked(tracked);
    let timer = !isPicked() && (clickerDoing === "tabata" || clickerDoing === "timer");
    let parts = tracked !== null && tracked.live ? null : trackerParts();
    let state = timer ? "timer" : parts !== null ? "parts" : read === null ? "idle" : tracked.live ? "live" : "finished";
    let logged = state === "finished" && isLogged(tracked, read);
    showState(state);
    document.body.toggleAttribute("data-logged", logged);
    // one under way comes straight back while connected
    document.body.toggleAttribute("data-clearable", state === "finished" || (state === "live" && !clickerLink.connected));
    if(state === "idle"){ return; }
    if(state === "parts"){ drawParts(parts); return; }
    document.getElementById("trackedName").innerText = timer ? "Running " + clickerDoing : trackerApps[tracked.a].name;
    if(timer){ return; }

    let length = read.tabata ? sessionLength({ "minutes" : Math.round(read.tabata.seconds / 60) }) : sessionLength(sessionTiming(read));
    document.getElementById("trackedWhen").innerText = joinDetail([logDate(read.date), clockTime(read.start), tracked.live ? "" : length]);
    let charts = document.getElementById("trackedCharts");
    trackerWidth = Math.round(charts.clientWidth) || 320;
    if(read.tabata){
        let { reps, grade, work, rest } = read.tabata;
        charts.innerHTML = `<p class="summary-total">${plural(reps, "rep")}${grade ? " of " + escapeHtml(grade) : ""} · ${work}s on, ${rest}s off</p>`;
    } else {
        charts.innerHTML = climbFigures(trackerApps[tracked.a].log, trackedEntry(tracked, read), null, trackerWidth);
    }
    document.getElementById("saveTrackedName").innerText = trackerApps[tracked.a].name.toUpperCase();
    if(logged){ document.getElementById("shareTracked").hidden = !canShareFile(trackedFile()); }
}

/* ================= Saving it ================= */

// The title, note and rating: as put in here, or as they are in the log
function showNotes(){
    let read = tracked === null ? null : readTracked(tracked);
    let notes = read === null ? {} : tracked.notes || loggedEntry(tracked, read) || {};
    setStar(notes.rating || 0);
    let logged = read === null ? undefined : loggedEntry(tracked, read);
    openInjuryScores(read === null ? null : trackerApps[tracked.a].log, logged ? logged.id : null, null, notes.injuryScores);
    setSessionComment(notes.comment);
    setSessionTitle(notes.title);
}

// as each changes, from storeChange() in functions.js
function storeFinished(){
    if(tracked === null){ return; }
    tracked.notes = { "rating" : sessionRating, "comment" : sessionComment, "title" : sessionTitle, "injuryScores" : injuryScores };
    keepTracked();
}

// Into its app's log, over the one there if it was re-opened on the clicker since
function saveTracked(){
    let read = tracked === null || tracked.live ? null : readTracked(tracked);
    if(read === null){ return; }
    let entry = trackedEntry(tracked, read);
    let kept = loggedEntry(tracked, read);
    if(kept !== undefined){
        ["id", "ukcOff"].concat(read.tabata ? "kind" : []).forEach(name => { entry[name] = kept[name]; });
    }
    Object.assign(entry, { "rating" : sessionRating, "comment" : sessionComment, "title" : titleToSave() });
    if(!saveToLog(trackerApps[tracked.a].log, entry)){ return; }
    tracked.saved = trackerMark(tracked.c);
    tracked.notes = undefined;
    keepTracked();
    drawTracked();
    drawKept();
    if(clickerLink.connected){ answerClicker(true); }
    keepNoteToast();
}

/* ================= CSV ================= */

// local time, as a spreadsheet reads it
function csvTime(at){
    let when = new Date(at);
    return [when.getFullYear(), when.getMonth() + 1, when.getDate()].map(part => String(part).padStart(2, "0")).join("-") + " " + clockTime(at);
}

// A row a mark in the order made, or one for a tabata
function trackedCsv(from, read){
    let session = [trackerApps[from.a].name, csvTime(read.start), csvTime(read.finish)];
    let rows = read.tabata
        ? [["App", "Start", "Finish", "Work (s)", "Rest (s)", "Reps", "Time (s)", "Grade"],
           session.concat(read.tabata.work, read.tabata.rest, read.tabata.reps, read.tabata.seconds, read.tabata.grade || "")]
        : [["App", "Start", "Finish", "Type", "Grade", "Result"]].concat(read.marks.map(mark => session.concat(trackerKinds[mark.kind], mark.climb, mark.style)));
    return rows.map(row => row.join(",")).join("\r\n") + "\r\n";   // nothing in it needs quoting
}

function trackedFile(){
    let read = readTracked(tracked);
    return new File([trackedCsv(tracked, read)], `tracker-${tracked.a}-${read.date}.csv`, { "type" : "text/csv" });
}

function canShareFile(file){
    return Boolean(navigator.canShare && navigator.canShare({ "files" : [file] }));
}

function shareTracked(){
    navigator.share({ "files" : [trackedFile()], "title" : document.title }).catch(() => {});   // closing the sheet is a rejection too
}

function downloadTracked(){
    downloadFile(trackedFile());
}

document.addEventListener("DOMContentLoaded", () => {
    try { tracked = JSON.parse(localStorage.getItem(trackerKey)); } catch(err){}
    if(tracked === null || typeof tracked !== "object" || typeof tracked.c !== "string"){ tracked = null; }
    showNotes();
    trackedFromLink();
    drawTracked();
    // a change of width only: drawing changes the height
    new ResizeObserver(() => requestAnimationFrame(() => {
        let width = Math.round(document.getElementById("trackedCharts").clientWidth);
        if(width > 0 && width !== trackerWidth){ drawTracked(); }
    })).observe(document.getElementById("trackedCharts"));
});
