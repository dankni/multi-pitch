/* Injuries: each one's title and subtitle, when it started and whether it has healed, with its
   scores after each session on a line. Kept by common/bio.js. */
function addInjury(form){
    let name = document.getElementById("injuryName").value.trim();
    let date = document.getElementById("injuryStarted").value;
    if(name === "" || date === ""){ return; }
    if(!saveBio(bioInjuriesKey, { "id" : newBioId(bioInjuriesKey), "name" : name, "detail" : document.getElementById("injuryDetail").value.trim(), "date" : date, "healed" : false })){ return; }
    form.reset();
    document.getElementById("injuryStarted").value = today();
    drawBioPage();
}

function shownInjury(element){
    let id = Number(element.closest("[data-injury]").dataset.injury);
    return bioList(bioInjuriesKey).find(injury => injury.id === id);
}

// a field emptied goes back to what it was
function setInjuryName(input){
    let injury = shownInjury(input);
    let name = input.value.trim();
    if(name === ""){ input.value = injury.name; return; }
    saveBio(bioInjuriesKey, Object.assign(injury, { "name" : name }));
}

function setInjuryDetail(input){
    saveBio(bioInjuriesKey, Object.assign(shownInjury(input), { "detail" : input.value.trim() }));
}

function setInjuryStarted(input){
    let injury = shownInjury(input);
    if(input.value === ""){ input.value = injury.date; return; }
    saveBio(bioInjuriesKey, Object.assign(injury, { "date" : input.value }));
}

function setInjuryHealed(box){
    saveBio(bioInjuriesKey, Object.assign(shownInjury(box), { "healed" : box.checked }));
}

function deleteInjury(button){
    let injury = shownInjury(button);
    confirmToast(`Delete ${injury.name}?`, "DELETE", () => {
        bioList(bioScoresKey).filter(entry => entry.injury === injury.id).forEach(entry => removeBio(bioScoresKey, entry.id));
        removeBio(bioInjuriesKey, injury.id);
        drawBioPage();
    });
}

// the healed ones last, the latest started first
function drawBioPage(){
    let scores = bioList(bioScoresKey);
    let holder = document.getElementById("injuryList");
    let width = Math.max(240, (Math.round(holder.clientWidth) || 320) - 34);   // the card's padding and edges
    holder.innerHTML = bioList(bioInjuriesKey).reverse().sort((a, b) => Number(a.healed) - Number(b.healed)).map(injury => {
        let points = scores.filter(entry => entry.injury === injury.id).slice(-bioChartPoints)
            .map(entry => ({ "date" : entry.date, "value" : entry.score, "title" : `${logDate(entry.date)}: ${entry.score}/10` }));
        return `<section class="card injury" data-injury="${injury.id}">
            <input type="text" class="field" maxlength="16" value="${escapeHtml(injury.name)}" data-change="setInjuryName" aria-label="Title" />
            <input type="text" class="field" maxlength="40" value="${escapeHtml(injury.detail || "")}" data-change="setInjuryDetail" placeholder="Subtitle (optional)" aria-label="Subtitle" />
            <div class="injury-row">
                <label>Started <input type="date" class="field" value="${escapeHtml(injury.date)}" data-change="setInjuryStarted" /></label>
                <label>Healed <input type="checkbox" data-change="setInjuryHealed" data-untracked${injury.healed ? " checked" : ""} /></label>
            </div>
            ${points.length === 0 ? "" : `<figure><figcaption>Pain</figcaption>${lineChart(points, injury.name + " pain out of 10", width, [0, 10])}</figure>`}
            <button type="button" class="link-button danger-link" data-action="deleteInjury">Delete</button>
        </section>`;
    }).join("");
}

document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("injuryStarted").value = today();
    drawBioPage();
});
