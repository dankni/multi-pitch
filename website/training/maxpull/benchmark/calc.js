/* The rough guide's sums, with no page in them: test/benchmark-calc.test.js runs them in Node.
   Our own estimate for a hanging edge: expected % of body weight for the stronger hand =
   71 + 3.3 a grade step from 7a (6a+ to 6b is a step), 15 either side typical. Starred
   grades carry the line past where both its sources had figures. */

var guideGrades = ["5c", "6a", "6b", "6c", "7a", "7b", "7c", "8a", "8b", "8c"];
var guideSteps = [-7, -6, -4, -2, 0, 2, 4, 6, 8, 10];
var guideExtended = ["5c", "6a", "6b", "8b", "8c"];
var guideSpread = 15;

function benchRound(value){
    return Math.round(value * 10) / 10;
}

function benchKg(value){
    return typeof value === "number" && isFinite(value) && value > 0 ? value : null;
}

// in tenths, so 87.5 rounds up rather than float to 87.49999
function guideExpected(grade){
    return Math.round((710 + 33 * guideSteps[guideGrades.indexOf(grade)]) / 10);
}

function guideStronger(left, right, bodyWeight){
    let weight = benchKg(bodyWeight), hands = [benchKg(left), benchKg(right)].filter(kg => kg !== null);
    if(weight === null || hands.length === 0){ return null; }
    let kg = Math.max(...hands);
    return { "score" : benchRound(kg / weight * 100), "kg" : kg };
}

