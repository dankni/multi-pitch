/* Bio: body weight, injuries and how much each hurt after a session, loaded after
   functions.js on every page. The pages are weight/ and injuries/, reached from
   the Profile page's Bio card (common/account.js).

   Three lists, kept as the session logs are so a merge carries them
   (common/backup.js), but only in the account's copy with Sync to profile on:
     bioWeights  : { id, date, kg }
     bioInjuries : { id, date (started), name, detail (a subtitle), healed }
     bioScores   : { id, date, key (the session's log), session (its id), injury, score (0 to 10) }
   Scores are kept out of the session itself, which syncs whatever the switch says. */
var bioWeightsKey = "bioWeights";
var bioInjuriesKey = "bioInjuries";
var bioScoresKey = "bioScores";
var bioChartPoints = 50;

function bioList(key){
    let list;
    try { list = JSON.parse(localStorage.getItem(key)); } catch(err){ list = null; }
    return (Array.isArray(list) ? list : []).filter(entry => entry && typeof entry.date === "string")
        .sort((a, b) => a.date.localeCompare(b.date) || (a.updated || 0) - (b.updated || 0));
}

// Never a date for an id: a deleted id stays deleted through a merge
function newBioId(key){
    return Math.max(Date.now(), ...bioList(key).map(entry => entry.id + 1));
}

// false, with a warning, when it couldn't be saved
function saveBio(key, entry){
    let list = bioList(key).filter(item => item.id !== entry.id);
    list.push(Object.assign({}, entry, { "updated" : Date.now() }));
    try {
        setLog(key, list);
    } catch(err){
        toast("Not saved", null, true, true);
        return false;
    }
    askToKeepStorage();
    if(typeof syncSoon === "function"){ syncSoon(); }
    return true;
}

function removeBio(key, id){
    setLog(key, bioList(key).filter(entry => entry.id !== id));
    noteDeleted(key, id);
}

// a merge brought in something new - from applyBackup()
function bioChanged(){
    drawInjuryScores();
    if(typeof drawBioPage === "function"){ drawBioPage(); }
}

/* ================= Weight ================= */

// The weight on a day: the last one up to it, or the first there is. null with none.
function bioWeightOn(date){
    let weights = bioList(bioWeightsKey);
    let before = weights.filter(entry => entry.date <= date);
    let entry = before.length > 0 ? before[before.length - 1] : weights[0];
    return entry === undefined ? null : entry.kg;
}

// One a day: another on the same date replaces it
function setBioWeight(date, kg){
    let same = bioList(bioWeightsKey).filter(entry => entry.date === date).pop();
    return saveBio(bioWeightsKey, { "id" : same ? same.id : newBioId(bioWeightsKey), "date" : date, "kg" : Math.round(kg * 10) / 10 });
}

// Max Pull's own weight, from before there was a Bio
function adoptPullWeight(){
    let kg = parseFloat(localStorage.getItem("maxPullBodyWeight"));
    if(kg > 0 && bioList(bioWeightsKey).length === 0 && !setBioWeight(today(), kg)){ return; }
    localStorage.removeItem("maxPullBodyWeight");
}
adoptPullWeight();

/* ================= Injury scores =================
   A bar of 0 to 10 for each injury not healed, under the rating wherever there is
   an #injuryScores: the save panel, the summary and the arcade's last screen. One
   left alone saves nothing. saveToLog() keeps them as it saves the session. */
var injuryScores = {};     // { injury id : score } for the session being saved
var injuryScoresOn = null; // its date

function savedInjuryScores(key, session){
    let scores = {};
    bioList(bioScoresKey).filter(entry => entry.key === key && entry.session === session)
        .forEach(entry => { scores[entry.injury] = entry.score; });
    return scores;
}

// A session opened: draft is what was picked before a reload, else what is in the log
function openInjuryScores(key, session, date, draft){
    injuryScores = Object.assign({}, draft || savedInjuryScores(key, session));
    injuryScoresOn = date || null;
    drawInjuryScores();
}

function clearInjuryScores(){
    openInjuryScores(null, null);
}

function drawInjuryScores(){
    let holder = document.getElementById("injuryScores");
    if(holder === null){ return; }
    holder.innerHTML = bioList(bioInjuriesKey)
        .filter(injury => injury.id in injuryScores || (!injury.healed && (injuryScoresOn === null || injury.date <= injuryScoresOn)))
        .map(injury => {
            let options = "";
            for(let i = 0; i <= 10; i++){
                let picked = injuryScores[injury.id] === i;
                options += `<button type="button" class="icon-button pain-option rating-${i <= 3 ? 4 : i <= 6 ? 2 : 1}${picked ? " active" : ""}" data-action="scoreInjury"
                    data-score="${i}" aria-pressed="${picked}" aria-label="${escapeHtml(injury.name)} pain ${i} of 10">${i}</button>`;
            }
            return `<div class="rating-row pain-row"><p class="save-title">${escapeHtml(injury.name)}<small>${escapeHtml(injury.detail || "Pain")}</small></p>`
                + `<div class="rating-bar pain-bar" data-injury="${injury.id}">${options}</div></div>`;
        }).join("");
}

function scoreInjury(option){
    let bar = option.closest(".pain-bar");
    bar.querySelectorAll(".pain-option").forEach(other => {
        other.classList.toggle("active", other === option);
        other.setAttribute("aria-pressed", String(other === option));
    });
    injuryScores[bar.dataset.injury] = Number(option.dataset.score);
    if(session){
        session.injuryScores = Object.assign({}, injuryScores);
        keepSession();
    }
    storeChange();
}

// Slid along as well as tapped
var painBar = null;
document.addEventListener("pointerdown", event => { painBar = event.target.closest ? event.target.closest(".pain-bar") : null; });
["pointerup", "pointercancel"].forEach(type => document.addEventListener(type, () => { painBar = null; }));
document.addEventListener("pointermove", event => {
    if(painBar === null){ return; }
    let box = painBar.getBoundingClientRect();
    let under = document.elementFromPoint(event.clientX, box.top + box.height / 2);
    let option = under === null ? null : under.closest(".pain-option");
    if(option !== null && painBar.contains(option) && !option.classList.contains("active")){ scoreInjury(option); }
});

// from saveToLog(), which says so if it can't be written
function keepInjuryScores(key, entry){
    let list = bioList(bioScoresKey), changed = false;
    Object.keys(injuryScores).forEach(injury => {
        let id = `${key}-${entry.id}-${injury}`;
        let at = list.findIndex(item => item.id === id);
        if(at !== -1 && list[at].score === injuryScores[injury] && list[at].date === entry.date){ return; }
        let score = { "id" : id, "date" : entry.date, "key" : key, "session" : entry.id, "injury" : Number(injury),
            "score" : injuryScores[injury], "updated" : Date.now() };
        at === -1 ? list.push(score) : list[at] = score;
        changed = true;
    });
    if(changed){ setLog(bioScoresKey, list); }
}

// from noteDeleted(): a deleted session's scores go with it
function forgetInjuryScores(key, session){
    bioList(bioScoresKey).filter(entry => entry.key === key && entry.session === session)
        .forEach(entry => removeBio(bioScoresKey, entry.id));
}

// "Left finger 3/10" for a session's row in a log, escaped
function injuryScoreText(key, session){
    let scores = savedInjuryScores(key, session);
    return joinDetail(bioList(bioInjuriesKey).filter(injury => injury.id in scores)
        .map(injury => `${escapeHtml(injury.name)} ${scores[injury.id]}/10`));
}

document.addEventListener("DOMContentLoaded", drawInjuryScores);
