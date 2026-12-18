// Draws a climb's topoData onto a canvas. Shared by the climb card (main.js) and the topo editor.
// Coordinates in topoData are pixels of the original photo; `scale` maps them to CSS pixels.

export const colors = {
    line: "rgba(204,25,29,0.95)",
    belay: "rgb(236,142,140,0.9)",
    decentBelay: "rgba(84, 122, 183, 0.9)",
    decentLine: "rgb(1, 70, 181, 0.95)",
    infoBox: 'rgba(28, 35, 49, 0.95)',
    altLine: "rgba(255, 239, 101, 0.85)",
    altBelay: "rgba(255, 239, 101, 0.95)",
};

export const allLayers = { infoBox: true, route: true, belays: true, descent: true, labels: true, alternatives: true };

// Sizes for one draw, derived from the scale and the topo's belaySize
function sizes(topo, scale) {
    const s = (n) => n * scale;
    const belaySize = s(topo.belaySize || 24);
    const belayScale = belaySize / s(24);
    return {
        s,
        belaySize,
        lineWidth: s(6) * belayScale,
        fontsize: s(55) * belayScale,
        dashSpace: [s(32) * belayScale, s(8) * belayScale, s(5) * belayScale, s(8) * belayScale],
        dotted: [s(5) * belayScale, s(10) * belayScale],
        arrowSize: 20 * belayScale,
    };
}

const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const hasText = (t) => t !== null && t !== undefined && t !== '';
const isPath = (path) => Array.isArray(path) && path.length > 1 && path.every(isPoint);

// Called through this object so tests can wrap them
export const helpers = {
    drawBelay(context, x, y, line, fill, z) {
        if (x > 0 && y > 0) {
            context.strokeStyle = line;
            context.setLineDash([]);
            context.lineWidth = z.lineWidth;
            context.fillStyle = fill;
            context.beginPath();
            context.arc(z.s(x), z.s(y), z.belaySize, 0, 2 * Math.PI, false);
            context.fill();
            context.stroke();
            context.closePath();
        }
    },

    annotate(context, msg, x, y, color, z) {
        context.font = "bold " + (z.fontsize * 0.8) + "px sans-serif";
        context.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        context.lineWidth = z.s(10);
        context.strokeText(msg, x, y);
        context.fillStyle = color;
        context.fillText(msg, x, y);
    },

    drawLine(context, arrayOfxy, dashed, arrowEnd, color, z) {
        const s = z.s;
        context.beginPath();
        context.moveTo(s(arrayOfxy[0][0]), s(arrayOfxy[0][1]));
        let i;
        for (i = 0; i < arrayOfxy.length - 2; i++) {
            context.quadraticCurveTo(s(arrayOfxy[i][0]),
                s(arrayOfxy[i][1]),
                s((arrayOfxy[i][0] + arrayOfxy[i + 1][0]) / 2),
                s((arrayOfxy[i][1] + arrayOfxy[i + 1][1]) / 2));
        }
        context.quadraticCurveTo(s(arrayOfxy[i][0]), s(arrayOfxy[i][1]), s(arrayOfxy[i + 1][0]), s(arrayOfxy[i + 1][1]));
        context.strokeStyle = color;
        context.lineWidth = z.lineWidth;
        context.lineCap = 'round';
        context.setLineDash(dashed === true ? z.dashSpace : z.dotted);
        context.stroke();
        if (arrowEnd === true) {
            helpers.drawArrowhead(context, arrayOfxy[arrayOfxy.length - 2], arrayOfxy[arrayOfxy.length - 1], z.arrowSize, color, z);
        }
    },

    drawArrowhead(context, from, to, radius, color, z) {
        const s = z.s;
        context.beginPath();
        let angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
        context.moveTo(s(radius * Math.cos(angle) + to[0]), s(radius * Math.sin(angle) + to[1]));
        for (let k = 0; k < 2; k++) {
            angle += (2 * Math.PI) / 3;
            context.lineTo(s(radius * Math.cos(angle) + to[0]), s(radius * Math.sin(angle) + to[1]));
        }
        context.closePath();
        context.fillStyle = color;
        context.fill();
    },
};

// Largest scale that fits the photo in both the holder's width and maxHeight, never above 1
export function fitScale(img, holderWidth, maxHeight) {
    const byHeight = maxHeight < img.height ? maxHeight / img.height : 1;
    const byWidth = holderWidth ? holderWidth / img.width : 1;
    return Math.min(byHeight, byWidth);
}

function loadImage(src) {
    return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(image); // a missing flag or logo shouldn't stop the topo
        image.src = src;
    });
}

// Resolves once the photo has loaded; imgSrc overrides topo.image (e.g. an object URL of a local file)
export function loadTopoImages(topo, imgSrc) {
    return Promise.all([
        loadImage(imgSrc || topo.image),
        topo.flag ? loadImage(topo.flag) : Promise.resolve(new Image()),
        loadImage('/img/logo/mp-logo-white.png'),
    ]).then(([img, flag, logo]) => ({ img, flag, logo }));
}

export function drawTopo(target, topo, images, { scale = 1, density = 1, layers = allLayers } = {}) {
    const { img, flag, logo } = images;
    const z = sizes(topo, scale);
    const s = z.s;
    const ctx = target.getContext('2d');

    const imgWidth = s(img.width);
    const imgHeight = s(img.height);
    const flagWidth = s(100);
    const flagLeftMargin = s(80);
    const flagHeight = flag.width ? flagWidth * (flag.height / flag.width) : 0;
    const boxHeight = s(100);
    target.style.width = imgWidth + "px";
    target.style.height = imgHeight + "px";
    target.width = Math.round(imgWidth * density); // a fraction would be truncated
    target.height = Math.round(imgHeight * density);

    ctx.scale(density, density);
    ctx.drawImage(img, 0, 0, imgWidth, imgHeight);

    if (layers.infoBox) {
        ctx.beginPath();
        ctx.fillStyle = colors.infoBox;
        ctx.rect(0, imgHeight - boxHeight, imgWidth, imgHeight);
        ctx.fill();
        if (flagHeight) {
            ctx.drawImage(flag, flagLeftMargin, (imgHeight - boxHeight + ((boxHeight - flagHeight) / 2)), flagWidth, flagHeight);
        }
        if (logo.width) {
            ctx.drawImage(logo, (imgWidth - s(520)), (imgHeight - s(90)), s(75), s(75));
        }
        ctx.font = s(55) + "px sans-serif";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(topo.title || '', flagLeftMargin * 2 + flagWidth, imgHeight - s(35));
        ctx.fillText('multi-pitch.com', (imgWidth - s(420)), imgHeight - s(35));
    }

    if (layers.route && isPath(topo.route)) {
        helpers.drawLine(ctx, topo.route, true, false, colors.line, z);
    }

    if (layers.alternatives && Array.isArray(topo.alternatives)) {
        for (const alt of topo.alternatives) {
            if (!isPath(alt.route)) continue;
            helpers.drawLine(ctx, alt.route, true, false, colors.altLine, z);
            helpers.drawBelay(ctx, alt.route[0][0], alt.route[0][1], colors.altBelay, colors.altBelay, z);
            if (hasText(alt.reference)) {
                helpers.annotate(ctx, alt.reference, s(alt.route[0][0] - 12), s(alt.route[0][1] + 12), "rgb(0,0,0)", z);
            }
        }
    }

    for (const pitch of topo.pitches || []) {
        if (layers.belays && isPoint(pitch.belayPosition)) {
            helpers.drawBelay(ctx, pitch.belayPosition[0], pitch.belayPosition[1], colors.line, colors.belay, z);
        }
        if (layers.labels && isPoint(pitch.labelPosition)) {
            const x = s(pitch.labelPosition[0]);
            const y = s(pitch.labelPosition[1]);
            if (hasText(pitch.height)) {
                helpers.annotate(ctx, pitch.height, x, y, colors.line, z);
            }
            if (hasText(pitch.grade)) {
                helpers.annotate(ctx, pitch.grade, x, y + (z.fontsize * 1.3), colors.line, z);
            }
        }
    }

    if (layers.descent) {
        for (const d of topo.decent || []) {
            if (isPoint(d.anchor)) {
                helpers.drawBelay(ctx, d.anchor[0], d.anchor[1], colors.decentLine, colors.decentBelay, z);
            }
            if (layers.labels && hasText(d.label) && isPoint(d.labelPosition)) {
                helpers.annotate(ctx, d.label, s(d.labelPosition[0]), s(d.labelPosition[1]), colors.decentLine, z);
            }
            if (isPath(d.path)) {
                helpers.drawLine(ctx, d.path, true, true, colors.decentLine, z);
            }
        }
    }
    target.dataset.success = 'true'; // for automated testing
}
