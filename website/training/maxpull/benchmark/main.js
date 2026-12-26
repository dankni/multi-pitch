/* Benchmark, under Max Pull's chart: the latest pull's stronger hand against the rough
   guide's grades. The sums are in calc.js. Body weight stays on this device: its key
   is not in the backup. */

var benchWeightKey = "maxPullBodyWeight";

function benchDeviceWeight(){
    let kg = parseFloat(localStorage.getItem(benchWeightKey));
    return isFinite(kg) && kg > 0 ? kg : null;
}

// Max pulls the guide can use: a hand recorded
function benchEntries(){
    return getLog("maxPullLog").filter(entry => entry && typeof entry.date === "string"
        && (benchKg(entry.left) !== null || benchKg(entry.right) !== null))
        .sort((a, b) => a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1);
}

function drawBenchmark(){
    let entries = benchEntries();
    let entry = entries.length > 0 ? entries[entries.length - 1] : null;
    // the day's own body weight, else the one on this device
    let weight = entry && benchKg(entry.bodyWeight) !== null ? entry.bodyWeight : benchDeviceWeight();
    let stronger = entry ? guideStronger(entry.left, entry.right, weight) : null;
    let rows = guideGrades.map(grade => {
        let mid = guideExpected(grade);
        return { "grade" : grade, "mid" : mid, "low" : mid - guideSpread, "high" : mid + guideSpread, "extended" : guideExtended.includes(grade) };
    });
    // the user's line says where they are, so only a missing body weight is asked for here
    document.getElementById("guideSummary").innerHTML = entry && !stronger
        ? `<button type="button" class="link-button" data-action="openBenchSettings">Add your body weight</button>` : "";
    let values = [rows[0].low, rows[rows.length - 1].high].concat(stronger ? [stronger.score] : []);
    let step = niceStep((Math.max(...values) - Math.min(...values)) / 5);
    let scale = { "min" : Math.floor(Math.min(...values) / step) * step, "max" : Math.ceil(Math.max(...values) / step) * step, "step" : step };
    document.getElementById("guideChart").innerHTML = rangeRows(rows.map(row => ({
        "name" : row.grade + (row.extended ? "*" : ""),
        "band" : [row.low, row.mid, row.high],
        "extended" : row.extended,
        "label" : `${row.grade}${row.extended ? ", extended" : ""}: expected ${row.mid}%, typical ${row.low} to ${row.high}%`
    })), stronger ? { "value" : stronger.score, "label" : `You ${Math.round(stronger.score)}% · ${stronger.kg} kg` } : null, scale);
    document.getElementById("guideLegend").innerHTML = chartLegend([
        { "cls" : "band", "name" : "Typical range" },
        { "cls" : "median", "name" : "Expected" }
    ]);
    document.getElementById("guideTable").innerHTML = `<div class="bench-scroll"><table class="bench-data"><caption>% of body weight, stronger hand</caption><thead><tr><th scope="col">Lead grade</th><th scope="col">Expected</th><th scope="col">Typical range</th>${weight ? `<th scope="col">At ${weight} kg</th>` : ""}</tr></thead><tbody>`
        + rows.map(row => `<tr><th scope="row">${row.grade}${row.extended ? "*" : ""}</th><td>${row.mid}%</td><td>${row.low}–${row.high}%</td>${weight ? `<td>${Math.round(row.mid * weight / 100)} kg</td>` : ""}</tr>`).join("")
        + `</tbody></table></div>`;
}

// body weight is under the cog
function toggleBenchTable(button){
    let open = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(open));
    document.getElementById("guideTable").hidden = !open;
}

function openBenchAbout(){
    document.getElementById("aboutMaxPull").open = true;
    openOverlay("about");
    document.getElementById("aboutMaxPull").scrollIntoView({ "block" : "start" });
}

function openBenchSettings(){
    openOverlay("settings");
    document.getElementById("benchWeight").focus();
}

function setBenchWeight(input){
    let kg = parseFloat(input.value);
    isFinite(kg) && kg > 0 ? localStorage.setItem(benchWeightKey, kg) : localStorage.removeItem(benchWeightKey);
    drawBenchmark();
}

document.addEventListener("DOMContentLoaded", () => {
    let weight = benchDeviceWeight();
    if(weight !== null){ document.getElementById("benchWeight").value = weight; }
});
