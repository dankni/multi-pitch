/* The UKC logbook, from the CSV export UKC gives a logged-in climber - UKC has no
   API, so the file is downloaded there and chosen here, and each replaces the
   last. The progress page charts it and lists its days; the trad app imports it.

   Trad, sport and bouldering with a full date are kept, on this device only. UIAA
   grades are turned roughly into British for trad and French for sport, and
   boulder grades - Font, V or British tech - into the nearest V, so each lands on
   its chart's ladder; other trad grades are too loose a fit to guess. A top rope
   UKC calls trad but grades French, as on sandstone, counts as sport.

   A day the trad app has logged is merged with that day in UKC as one session,
   unless the session's switch is turned off (ukcOff) - see session() below.
   ukc.climbs() leaves out that day's routes, which the session carries. */
var ukc = (function(){
    const key = "ukcLogbook";
    const tradLogKey = "tradLog";

    const monthNumbers = { "jan" : "01", "feb" : "02", "mar" : "03", "apr" : "04", "may" : "05", "jun" : "06",
                           "jul" : "07", "aug" : "08", "sep" : "09", "oct" : "10", "nov" : "11", "dec" : "12" };

    // UIAA to British, roughly, for a trad route in the Alps or the Dolomites
    const uiaaToBritish = {
        "III" : "D", "III+" : "VD", "IV-" : "VD", "IV" : "S", "IV+" : "HS",
        "V-" : "HS", "V" : "VS", "V+" : "HVS", "VI-" : "HVS", "VI" : "E1", "VI+" : "E2",
        "VII-" : "E2", "VII" : "E3", "VII+" : "E4", "VIII-" : "E5", "VIII" : "E5",
        "VIII+" : "E6", "IX-" : "E7", "IX" : "E7", "IX+" : "E8", "X-" : "E9", "X" : "E9"
    };
    // and to French, for a sport route graded UIAA
    const uiaaToFrench = {
        "III" : "3", "III+" : "3+", "IV-" : "4a", "IV" : "4b", "IV+" : "4c",
        "V-" : "5a", "V" : "5b", "V+" : "5c", "VI-" : "6a", "VI" : "6a+", "VI+" : "6b",
        "VII-" : "6b+", "VII" : "6c", "VII+" : "7a", "VIII-" : "7a+", "VIII" : "7b",
        "VIII+" : "7b+", "IX-" : "7c", "IX" : "7c+", "IX+" : "8a", "X-" : "8a+", "X" : "8b"
    };

    // Font to V: the gym session's table, and the half grades it has no row for
    const fontToV = {
        "3" : "V0", "4" : "V0", "4+" : "V0", "5" : "V1", "5+" : "V2",
        "6A" : "V3", "6A+" : "V3", "6B" : "V4", "6B+" : "V4", "6C" : "V5", "6C+" : "V5",
        "7A" : "V6", "7A+" : "V7", "7B" : "V8", "7B+" : "V8", "7C" : "V9", "7C+" : "V10",
        "8A" : "V11", "8A+" : "V12", "8B" : "V13", "8B+" : "V14", "8C" : "V15", "8C+" : "V16", "9A" : "V17"
    };

    // Quoted fields, "" inside them and line breaks in the notes - the export has all three
    function parseCsv(text){
        let rows = [], row = [], field = "", quoted = false;
        for(let i = 0; i < text.length; i++){
            let c = text[i];
            if(quoted){
                if(c === '"' && text[i + 1] === '"'){ field += '"'; i++; }
                else if(c === '"'){ quoted = false; }
                else { field += c; }
            } else if(c === '"'){ quoted = true; }
            else if(c === ","){ row.push(field); field = ""; }
            else if(c === "\n" || c === "\r"){
                if(c === "\r" && text[i + 1] === "\n"){ i++; }
                row.push(field); rows.push(row); row = []; field = "";
            }
            else { field += c; }
        }
        if(field !== "" || row.length > 0){ row.push(field); rows.push(row); }
        return rows;
    }

    // 31/Aug/26 as 2026-08-31, or null for a date UKC only knows in part (???/2024)
    function ukcDate(text){
        let parts = /^(\d{1,2})\/([A-Za-z]{3})\/(\d{2}|\d{4})$/.exec(String(text).trim());
        if(!parts || !monthNumbers[parts[2].toLowerCase()]){ return null; }
        let year = parts[3].length === 2 ? "20" + parts[3] : parts[3];
        return year + "-" + monthNumbers[parts[2].toLowerCase()] + "-" + parts[1].padStart(2, "0");
    }

    // The first word of a sport grade as French - 6b+, 4c - or null if it is not one
    function frenchGrade(word){
        let french = word.toLowerCase();
        if(uiaaToFrench[word.toUpperCase()]){ french = uiaaToFrench[word.toUpperCase()]; }
        return /^[3-9][abc]?\+?$/.test(french) ? french : null;
    }

    // "HVS 5a" as HVS, "IV+" as HS; null for anything else
    function tradGrade(text){
        let word = String(text).trim().split(/\s+/)[0].toUpperCase();
        let british = word === "MOD" ? "M" : word;
        if(tradLadder.includes(british)){ return british; }
        return uiaaToBritish[word] || null;
    }

    // "5c" as 5+, "6a+" as it is - the sport ladder counts 4, 4+, 5 and 5+ below 6a
    function sportGrade(text){
        let french = frenchGrade(String(text).trim().split(/\s+/)[0]);
        if(french === null){ return null; }
        let low = /^([3-5])([abc]?)(\+?)$/.exec(french);
        if(low){
            let number = Math.max(4, Number(low[1]));
            let plus = low[3] === "+" || low[2] === "c" ? "+" : "";
            return number + plus;
        }
        return sportLadder.includes(french) ? french : null;
    }

    /* The nearest V: "f6A" or "6A" as V3, "f6B/+" as V4 (the lower), "V3-4" or "V3+"
       as V3, VB as V0, and a British tech grade - lower case, where Font has a
       capital - by the gym table in common/grades.js, "5c" as V5; null for anything else */
    function boulderGrade(text){
        let word = String(text).trim().replace(/^font\s+/i, "f").split(/\s+/)[0].replace(/[?*]+$/, "");
        let tech = /^([3-7])[abc]$/.exec(word);
        if(tech){
            if(Number(tech[1]) < 4){ return "V0"; }
            let row = boulderGradeTable.find(row => row.brit === word);
            return row ? row.v : null;
        }
        let upper = word.toUpperCase();
        if(upper === "VB" || upper === "VB+" || upper === "V0-"){ return "V0"; }
        let v = /^V(\d{1,2})[+-]?(?:[-/]V?\d{1,2})?$/.exec(upper);
        if(v){ return Number(v[1]) <= 17 ? "V" + Number(v[1]) : null; }
        return fontToV[upper.replace(/^F(ONT)?/, "").split("/")[0]] || null;
    }

    const gradeOf = { "trad" : tradGrade, "sport" : sportGrade, "bouldering" : boulderGrade };

    // Read a whole export and save it in place of any earlier one
    function importText(text){
        let rows = parseCsv(String(text).replace(/^﻿/, ""));
        let header = (rows.shift() || []).map(name => name.trim().toLowerCase());
        let at = name => header.indexOf(name);
        if(at("grade") === -1 || at("date") === -1 || at("type") === -1){
            throw new Error("that is not a UKC logbook export");
        }
        let climbs = [], leftOut = 0;
        rows.forEach(row => {
            let type = String(row[at("type")] || "").trim().toLowerCase();
            if(!gradeOf[type]){ return; }
            let date = ukcDate(row[at("date")]);
            let grade = gradeOf[type](row[at("grade")]);
            let field = name => at(name) === -1 ? "" : String(row[at(name)] || "").trim();
            // a top rope graded French, as on sandstone
            if(type === "trad" && grade === null && /^tr\b/i.test(field("style"))){
                grade = sportGrade(row[at("grade")]);
                if(grade !== null){ type = "sport"; }
            }
            if(date === null || grade === null){ leftOut++; return; }
            climbs.push({ "date" : date, "grade" : grade, "type" : type === "bouldering" ? "boulder" : type,
                          "name" : field("name"), "crag" : field("crag"), "notes" : field("notes") });
        });
        // a UTC day, as the apps date their sessions
        let saved = { "imported" : new Date().toISOString().slice(0, 10), "climbs" : climbs, "leftOut" : leftOut };
        localStorage.setItem(key, JSON.stringify(saved));
        return saved;
    }

    function load(){
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(key)); } catch(err){ saved = null; }
        return saved && Array.isArray(saved.climbs) ? saved : null;
    }

    /* "Merge with UKC", on unless switched off: a trad app session and that day
       in UKC as one session. The session's time stands, and its note unless it
       has none, when it takes UKC's as a UKC day's would read; its trad climbs
       are UKC's routes that day if UKC has more. UKC labels trad and sport
       loosely, so every route that day folds in as trad, at the nearest British
       grade - only its boulders are counted as ever. Unmerged, the two are
       separate sessions. Two sessions on one day: the first saved takes the merge.
       A session with sport of its own takes only UKC's trad, and one with boulders
       stands in for UKC's that day, so nothing counts twice. */
    function mergedDays(){
        let log = null;
        try { log = JSON.parse(localStorage.getItem(tradLogKey)); } catch(err){ log = null; }
        let days = new Map();
        (Array.isArray(log) ? log : []).forEach(entry => {
            if(!entry || entry.ukcOff === true || typeof entry.date !== "string"){ return; }
            if(!days.has(entry.date) || entry.id < days.get(entry.date).id){ days.set(entry.date, entry); }
        });
        return days;
    }

    function allClimbs(){
        let logbook = load();
        return logbook === null ? [] : logbook.climbs.filter(climb => climb && typeof climb.date === "string");
    }

    const has = list => Array.isArray(list) && list.length > 0;
    const isRoute = climb => climb.type === "trad" || climb.type === "sport";

    // Every imported climb, less the routes of a day merged into a trad app session
    function climbs(){
        let merged = mergedDays();
        return allClimbs().filter(climb => !merged.has(climb.date) || !(isRoute(climb) || has(merged.get(climb.date).boulders)));
    }

    // French to British the way UIAA goes both ways above, and the sport ladder's 4 to 5+ below 6a
    const frenchToBritish = Object.assign({ "4" : "S", "4+" : "HS", "5" : "VS", "5+" : "HVS" },
        Object.fromEntries(Object.entries(uiaaToFrench).map(([uiaa, french]) => [french, uiaaToBritish[uiaa]])));

    // A route as trad, at its grade or the nearest British one; null where there is none
    function asTrad(climb){
        if(tradLadder.includes(climb.grade)){ return climb.grade; }
        return frenchToBritish[climb.grade] || null;
    }

    // A day's climbs' note as UKC has it: the hardest climb's name and notes
    function note(dayClimbs){
        let best = hardest(dayClimbs);
        return best !== null && best.name && best.notes ? best.name + ": " + best.notes : "";
    }

    /* A trad app session as it counts: { climbs, comment, merged }. Unmerged, or
       with no UKC logbook, just its own. */
    function session(entry){
        let own = Array.isArray(entry.climbs) ? entry.climbs : [];
        let comment = typeof entry.comment === "string" ? entry.comment : "";
        let day = entry.ukcOff === true || load() === null || (mergedDays().get(entry.date) || {}).id !== entry.id ? []
            : allClimbs().filter(climb => (has(entry.sport) ? climb.type === "trad" : isRoute(climb)) && climb.date === entry.date);
        if(day.length === 0){
            return { "climbs" : own, "comment" : comment, "merged" : false };
        }
        let theirs = day.map(asTrad).filter(grade => grade !== null);
        return { "climbs" : theirs.length > own.length ? theirs : own, "comment" : comment || note(day), "merged" : true };
    }

    /* The hardest of a day's climbs. Trad outranks sport and sport a boulder - the
       ladders do not line up, and a day with more than one is a route day with a
       warm up. Between two at the same grade, the one with notes wins, so the day
       has something to say. */
    function hardest(dayClimbs){
        const boulders = 18;   // V0 to V17
        let rank = climb => climb.type === "trad" ? boulders + sportLadder.length + tradLadder.indexOf(climb.grade)
            : climb.type === "sport" ? boulders + sportLadder.indexOf(climb.grade)
            : Number(String(climb.grade).slice(1));
        return dayClimbs.reduce((best, climb) => {
            if(best === null || rank(climb) > rank(best)){ return climb; }
            return rank(climb) === rank(best) && !best.notes && climb.notes ? climb : best;
        }, null);
    }

    // A day's climbs in a line: "2 trad climbs, 3 boulders"
    function summary(dayClimbs){
        let count = type => dayClimbs.filter(climb => climb.type === type).length;
        return [["trad", "trad climb"], ["sport", "sport climb"], ["boulder", "boulder"]]
            .filter(([type]) => count(type) > 0)
            .map(([type, noun]) => plural(count(type), noun)).join(", ");
    }

    return { "key" : key, "tradLadder" : tradLadder, "sportLadder" : sportLadder,
             "importText" : importText, "load" : load, "climbs" : climbs, "session" : session, "note" : note,
             "hardest" : hardest, "summary" : summary,
             "sportGrade" : sportGrade };
})();

function chooseUkcFile(){
    document.getElementById("ukcFile").click();
}

// Straight to the progress page, to see what the logbook adds up to
function importUkcFile(input){
    let file = input.files && input.files[0];
    if(!file){ return; }
    file.text().then(text => {
        ukc.importText(text);
        location.href = "/training/progress/";
    }).catch(err => {
        let why = friendlyError(err, "");
        toast(why ? "Couldn't import the UKC logbook: " + why : "Couldn't import the UKC logbook - is it the CSV from UKC?", null, false, true);
    }).finally(() => { input.value = ""; });
}

function removeUkcLogbook(){
    confirmToast("Remove the imported UKC logbook from this device?", "REMOVE", () => {
        localStorage.removeItem(ukc.key);
        location.reload();
    });
}

// UKC's logo
var ukcIcon = '<svg class="ukc-logo" viewBox="0 0 457.9 167.8" aria-hidden="true" focusable="false">'
    + '<path d="M454.3 53.8c-10.5-10.1-26.2-17.2-45.8-17.2-27.9 0-43.9 19.7-43.9 47.3 0 28.7 18.2 47.3 45.6 47.3 20.2 0 32.7-5.7 47.6-16.9v41.5c-16.5 9.6-32.2 12-49.5 12-53.2 0-87.1-34.7-87.1-83.9 0-49.4 34.7-83.9 87.1-83.9 17.4 0 32.5 2.7 46.1 10.4v43.4z"/>'
    + '<path d="M269.7 2.8h49l-54.4 78.7 58.1 83.6h-49.8l-54.4-80.3zM174.9 2.8h42.4v162.3h-42.4z"/>'
    + '<path d="M0 2.8h42.4v95c0 26.8 11.4 36.1 30.5 36.1 11.7 0 19.1-1.1 26.8-2.2V2.8h42.4v156.5c-14.5 4.4-47.6 8.5-69.2 8.5C34.2 167.8 0 153 0 106.9z"/></svg>';

/* The import as a folding card, in the account panel and the progress page's
   settings, which can both be on one page - so its ids are given:
   { details, file, choose, imported, status } */
function ukcCard(ids){
    return `<section class="card-group folds">
        <details class="card" id="${ids.details}">
            <summary class="card-head">
                <span class="card-icon">${ukcIcon}</span>
                <h3 class="card-label">UKC logbook</h3>
                <span class="card-status" id="${ids.imported}"></span>
                ${foldChevron}
            </summary>
            <div class="card-body">
                <p>
                    Download the CSV from your
                    <a href="https://www.ukclimbing.com/logbook/" target="_blank">UKC logbook (DLOG format)</a>
                    and upload it here. Your trad and
                    sport climbs are then added to the charts and session logs. Any data is stored
                    on this device only. Uploading a CSV replaces the last one, so always download all data.
                    Your CSV is never uploaded anywhere.
                </p>
                <input type="file" id="${ids.file}" accept=".csv,text/csv" hidden data-change="importUkcFile" />
                <p class="button-row even">
                    <button type="button" class="quiet" data-action="${ids.choose}">Upload UKC Logbook CSV</button>
                </p>
                <p class="card-links" id="${ids.status}" hidden>
                    <button type="button" class="link-button" data-action="removeUkcLogbook">Remove</button>
                </p>
            </div>
        </details>
    </section>`;
}

// "Imported 2 Nov 2026", for the card's head
function ukcImportedOn(logbook){
    let day = new Date(logbook.imported + "T12:00:00");
    return "Imported " + (isNaN(day) ? logbook.imported : day.toLocaleDateString([], { "dateStyle" : "medium" }));
}
