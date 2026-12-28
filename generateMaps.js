import fs from 'fs';
import path from 'path';
import readline from 'readline/promises';

// Downloads the six map images for a climb from Mapbox: npm run generate-maps
// Run by hand for a new climb, then commit the .png files.
// Asks for the climb id (unless given: npm run generate-maps 55), then the Mapbox key, which is never saved.

const STYLE = 'mapbox/cj44mfrt20f082snokim4ungi'; // "North Star"
const ZOOM = '13.0';
const WIDTHS = [400, 1080, 1280];
const HEIGHT = 200;

async function ask(question) {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await prompt.question(question);
    prompt.close();
    return answer.trim();
}

function readClimb(id) {
    if (!/^\d+$/.test(id)) { throw new Error('The climb id must be a number'); }
    if (!fs.existsSync(`./website/data/climbs/${id}.json`)) { throw new Error(`No climb ${id}`); }
    const climb = JSON.parse(fs.readFileSync(`./website/data/climbs/${id}.json`, 'utf8')).climbData;
    if (!climb.mapImg?.url) { throw new Error(`Climb ${id} has no mapImg.url`); }
    const [lat, lon] = (climb.geoLocation || '').split(',').map(part => part.trim());
    if (!lat || !lon || isNaN(lat) || isNaN(lon)) { throw new Error(`Climb ${id} has no valid geoLocation`); }
    return { lat, lon, folder: path.join('./website', climb.mapImg.url) };
}

async function download({ lat, lon }, width, scale, token) {
    const params = new URLSearchParams({
        // hides the style's 30° grid lines, or the Greenwich meridian shows on maps near it
        setfilter: '["==","degrees",999]',
        layer_id: 'ne-10m-graticules-30-lines',
        access_token: token
    });
    const size = `${width}x${HEIGHT}${scale === 2 ? '@2x' : ''}`;
    const res = await fetch(`https://api.mapbox.com/styles/v1/${STYLE}/static/${lon},${lat},${ZOOM},0,0/${size}?${params}`);
    if (!res.ok) { throw new Error(`Mapbox ${res.status} for ${size}: ${await res.text()}`); }
    return { name: `${width}x${HEIGHT}x${scale}.png`, data: Buffer.from(await res.arrayBuffer()) };
}

async function generate() {
    const climb = readClimb(process.argv[2] || await ask('Climb id: '));
    const token = await ask('Mapbox key: ');
    if (!token) { throw new Error('No Mapbox key given'); }
    // all six before any is written, so a failure never leaves a mixed set
    const images = await Promise.all(WIDTHS.flatMap(width => [1, 2].map(scale => download(climb, width, scale, token))));
    fs.mkdirSync(climb.folder, { recursive: true });
    images.forEach(({ name, data }) => fs.writeFileSync(path.join(climb.folder, name), data));
    console.log(`Maps: ${images.length} saved in ${climb.folder}`);
}

generate().catch(err => {
    console.error(err.message);
    process.exit(1);
});
