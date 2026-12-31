/* Body weight: today's put in, the last 50 on a line and all of them listed.
   Kept by common/bio.js. */
function addWeight(form){
    let kg = parseFloat(document.getElementById("weightKg").value);
    let date = document.getElementById("weightDate").value;
    if(!(kg > 0) || date === "" || !setBioWeight(date, kg)){ return; }
    form.reset();
    document.getElementById("weightDate").value = today();
    drawBioPage();
}

function deleteWeight(button){
    let entry = bioList(bioWeightsKey).find(item => item.id === Number(button.dataset.id));
    if(entry === undefined){ return; }
    confirmToast(`Delete the weight from ${logDate(entry.date)}?`, "DELETE", () => {
        removeBio(bioWeightsKey, entry.id);
        drawBioPage();
    });
}

function drawBioPage(){
    let weights = bioList(bioWeightsKey);
    document.getElementById("weightData").hidden = weights.length === 0;
    let chart = document.getElementById("weightChart");
    let shown = weights.slice(-bioChartPoints);
    let kgs = shown.map(entry => entry.kg);
    // 10 kg clear of the least and the most, so no point sits on the baseline
    let range = [Math.max(0, Math.min(...kgs) - 10), Math.max(...kgs) + 10];
    chart.innerHTML = lineChart(shown.map(entry => ({
        "date" : entry.date, "value" : entry.kg, "title" : `${logDate(entry.date)}: ${entry.kg} kg`
    })), "Body weight in kg", Math.round(chart.clientWidth) || 320, range);
    document.getElementById("weightLog").innerHTML = weights.reverse().map(entry => `<li><span>${escapeHtml(logDate(entry.date))}</span>`
        + `<strong>${entry.kg} kg</strong>`
        + `<button type="button" class="icon-button demo-icon icon-trash" data-action="deleteWeight" data-id="${entry.id}" aria-label="Delete the weight from ${escapeHtml(logDate(entry.date))}"></button></li>`).join("");
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("weightDate").value = today();
    drawBioPage();
});
