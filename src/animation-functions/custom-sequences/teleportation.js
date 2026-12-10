import { buildFile } from "../file-builder/build-filepath.js"
import { addScreenShake } from "../../system-handlers/commonSequences.js";

export async function teleportation(handler, animationData) {

    const sourceToken = handler.sourceToken;
    const data = animationData.primary;
    const macro = animationData.macro;
    const screenShake = animationData.screenShake;
    //const sourceFX = animationData.sourceFX;


    const startFile = await buildFile("static", data.start, data.start.customPath);
    const endFile = await buildFile("static", data.end, data.end.customPath);
    const betweenFile = await buildFile("range", data.between, data.between.customPath);

    let sourceTokenGS = sourceToken.w / canvas.grid.size;

    let userIDs = Array.from(game.users).map(user => user.id);
    let gmIDs = Array.from(game.users).filter(i => i.isGM).map(user => user.id)

    const hideBorder = data.options.hideFromPlayers ? gmIDs : userIDs;
    //const userColor = game.user?.color ? "0x" + game.user.color.replace(/^#/, '') : 0x0D26FF;
    //const filePath = data.options.measureType === 'equidistant' ? "modules/autoanimations/animationPNG/teleportSquare.png" : "modules/autoanimations/animationPNG/teleportCircle.png"

    const delayFade = data.options.delayFade || 0;
    const delayReturn = data.options.delayReturn || 0;
    
    const borderSize = (sourceTokenGS / canvas.grid.size) + 0.5 + (data.options.range / canvas.dimensions.distance);

    const borderType = data.options.measureType === "equidistant" ? "roundedRect" : "circle";
    const borderLocation = borderType === "circle" ? {} : {offset: {x: -borderSize, y: -borderSize}, gridUnits: true};
    const borderData = {
        lineSize: 4,
        lineColor: game.user.color.toString(),
        radius: borderType === "circle" ? borderSize : .25,
        width: borderSize * 2,
        height: borderSize * 2,
        gridUnits: true,
        name: "teleBorder"
    }

    let borderSeq = await new Sequence(handler.sequenceData)

    const sourceLevel = (sourceToken?.document ?? sourceToken)?.level ?? canvas.level;
    
    let borderEffect = borderSeq.effect()
        .fadeIn(500)
        .persist()
        .fadeOut(500)
        .atLocation(sourceToken, borderLocation)
        .shape(borderType, borderData)
        .elevation(1)
        .forUsers(hideBorder)
        .name("teleportation")
        .opacity(0.75)
        .onLevels(sourceLevel);

    if (borderType === "circle") {
        borderEffect.loopProperty("shapes.teleBorder", "scale.x", { from: 0.98, to: 1.02, duration: 1500, pingPong: true, ease: "easeInOutSine" })
        borderEffect.loopProperty("shapes.teleBorder", "scale.y", { from: 0.98, to: 1.02, duration: 1500, pingPong: true, ease: "easeInOutSine" })    
    }
    borderSeq.play()

    let pos;

    const isValidPick = (pos) => {
        const origin = Number.isFinite(pos.elevation) ? { ...sourceToken.center, elevation: sourceToken.document.elevation } : sourceToken.center;
        if (!(canvas.grid.measurePath([origin, pos], { gridSpaces: true }).distance <= data.options.range)) {
            ui.notifications.error(game.i18n.format("autoanimations.settings.teleport"))
            return false;
        }
        if (data.options.checkCollision && testCollision(pos)) {
            ui.notifications.error(game.i18n.localize("autoanimations.ui.notify.pathBlocked"))
            return false;
        }
        return true;
    };

    if (game.Levels3DPreview?._active) {
        const circle3d = data.options.range ? new game.Levels3DPreview.CONFIG.entityClass.RangeRingEffect(sourceToken, data.options.range, game.user.color) : null;
        const tokenDoc = sourceToken.document;
        const regionData = {
            name: "teleportation",
            shapes: [{ type: "circle", x: 0, y: 0, radius: sourceToken.w / 2 }],
            color: game.user.color.css,
            levels: [tokenDoc.level ?? canvas.level?.id],
            elevation: { bottom: tokenDoc.elevation, top: tokenDoc.elevation + canvas.grid.distance },
        };
        const toPick = (document) => {
            const { x, y } = document.shapes.at(-1);
            const { bottom, top } = document.elevation;
            return { x, y, elevation: Math.round(((bottom + top) / 2) * 100) / 100 };
        };
        const landing = (point) => tokenDoc.getCenterPoint(tokenDoc.getSnappedPosition({ x: point.x - sourceToken.w / 2, y: point.y - sourceToken.h / 2 }));
        let region;
        try {
            region = await canvas.regions.placeRegion(regionData, {
                create: false,
                allowRotation: false,
                onMove: ({ shape, position }) => {
                    shape.move(landing(position));
                    return false;
                },
                preConfirm: ({ document }) => isValidPick(toPick(document)),
            });
        } finally {
            circle3d?.remove();
            if (!region?.shapes?.length) Sequencer.EffectManager.endEffects({ name: "teleportation" })
        }
        if (!region?.shapes?.length) return;
        pos = toPick(region);
        deleteTemplatesAndMove();
        return;
    }

    const onPick = (event) => {
        if (event.data.button !== 0) { return }
        pos = event.data.getLocalPosition(canvas.app.stage);
        if (!isValidPick(pos)) return;
        deleteTemplatesAndMove();
        canvas.app.stage.removeListener('pointerdown', onPick);
    };
    canvas.app.stage.addListener('pointerdown', onPick);

    function testCollision(pos) {
        const token3d = game.Levels3DPreview?._active && game.Levels3DPreview.object3dSight && game.Levels3DPreview.tokens[sourceToken.id];
        if (token3d) {
            return !!game.Levels3DPreview.interactionManager.computeSightCollision({ ...sourceToken.center, z: token3d.baseLosHeight }, { x: pos.x, y: pos.y, z: pos.elevation + token3d.tokenHeight }, "move");
        }
        let pointerCenter = canvas.grid.getCenterPoint({x: pos.x, y: pos.y});
        if (Number.isFinite(pos.elevation)) {
            const centerOffset = sourceToken.document.getMovementOrigin(sourceToken.document._source).elevation - sourceToken.document.elevation;
            pointerCenter = { ...pointerCenter, elevation: pos.elevation + centerOffset };
        }
        return sourceToken.checkCollision(pointerCenter)
    }

    async function deleteTemplatesAndMove() {

        const gridPos = sourceToken.document.getSnappedPosition({ x: pos.x - sourceToken.w / 2, y: pos.y - sourceToken.h / 2 });
        const center = sourceToken.document.getCenterPoint(gridPos);
        const centerPos = [center.x, center.y];

        Sequencer.EffectManager.endEffects({ name: "teleportation" })

        let aaSeq = new Sequence(handler.sequenceData);

        // Play Macro if Awaiting
        if (macro && macro.playWhen === "1" && !macro?.args?.warpgateTemplate) {
            handler.complileMacroSection(aaSeq, macro)
        }

        let startX = sourceToken.center?.x;
        let startY = sourceToken.center?.y;

        // Effects at a bare location have no elevation of their own
        const startElevation = handler.targetElevation(sourceToken);
        const endElevation = handler.targetElevation(pos);

        if (data.sound) {
            aaSeq.addSequence(data.sound)
        }
        if (screenShake) { addScreenShake(screenShake, aaSeq) }
        // Start Animation
        if (data.start) {
            let startEffect = aaSeq.effect()
            startEffect.file(startFile.file)
            startEffect.atLocation({x: startX, y: startY})
            startEffect.size(data.start.options.isRadius ? data.start.options.size * 2 : sourceTokenGS * 1.5 * data.start.options.size, { gridUnits: true })
            startEffect.opacity(data.start.options.opacity)
            startEffect.fadeIn(data.start.options.fadeIn)
            startEffect.fadeOut(data.start.options.fadeOut)
            startEffect.delay(data.start.options.delay)
            startEffect.playbackRate(data.start.options.playbackRate)
            startEffect.onLevels(sourceLevel);
            startEffect.elevation(startElevation, { absolute: true })
            if (data.start.options.elevation < 1) {
                startEffect.belowTokens(true)
            }
            //startEffect.randomRotation()
            if (data.start.options.isMasked) {
                startEffect.mask(sourceToken)
            }
        }
        //aaSeq.wait(250)

        // Between Animation
        if (data.between) {
            let betweenEffect = aaSeq.effect()
            betweenEffect.file(betweenFile.file)
            betweenEffect.atLocation({x: startX, y: startY})
            betweenEffect.delay(data.between.options.delay)
            betweenEffect.opacity(data.between.options.opacity)
            betweenEffect.stretchTo({ x: centerPos[0], y: centerPos[1] })
            betweenEffect.playbackRate(data.between.options.playbackRate)
            betweenEffect.onLevels(sourceLevel);
            betweenEffect.elevation(startElevation, { absolute: true })
            if (data.between.options.elevation < 1) {
                betweenEffect.belowTokens(true)
            }
        }

        // End Animation
        if (data.end) {
            let endEffect = aaSeq.effect()
            endEffect.file(endFile.file)
            endEffect.atLocation({ x: centerPos[0], y: centerPos[1] })
            endEffect.delay(data.end.options.delay)
            endEffect.size(data.end.options.isRadius ? data.end.options.size * 2 : sourceTokenGS * 1.5 * data.end.options.size, { gridUnits: true })
            endEffect.opacity(data.end.options.opacity)
            endEffect.fadeIn(data.end.options.fadeIn)
            endEffect.fadeOut(data.end.options.fadeOut)
            endEffect.playbackRate(data.end.options.playbackRate)
            endEffect.onLevels(sourceLevel);
            endEffect.elevation(endElevation, { absolute: true })
            if (data.end.options.elevation < 1) {
                endEffect.belowTokens(true)
            }
            //endEffect.randomRotation()
            if (data.end.options.isMasked) {
                endEffect.mask(sourceToken)
            }
        }

        // FadeOut Token
        if (data.options.alpha < 1) {
            let fadeSeq = aaSeq.animation()
            fadeSeq.on(sourceToken)
            fadeSeq.opacity(data.options.alpha)
            fadeSeq.delay(delayFade)
        }

        // Move Token
        if (!data.options.teleport) {
            let animSeq = aaSeq.animation()
            animSeq.on(sourceToken)
            animSeq.delay(data.options.delayMove)
            animSeq.moveTowards({ x: gridPos.x, y: gridPos.y, elevation: pos.elevation }, { relativeToCenter: false })
            animSeq.moveSpeed(data.options.speed)
        }
        
        // Token to Full Opacity
        if (data.options.alpha < 1) {
            let tokenSeq = aaSeq.animation()
            tokenSeq.on(sourceToken)
            tokenSeq.opacity(1)
            tokenSeq.delay(delayFade + delayReturn)
            //tokenSeq.fadeIn(data.end.options.tokenIn)
        }

        // Macro if Concurrent
        if (macro && macro.playWhen === "0" && !macro?.args?.warpgateTemplate) {
            handler.runMacro(macro)
        }

        // Macro if Awaiting Animation. This will respect the Delay/Wait options in the Animation chains
        if (macro && macro.playWhen === "3") {
            handler.complileMacroSection(aaSeq, macro)
        }

        // Play Sequence
        aaSeq.play().then(() => {
            // Teleport Token
            if (!data.options.teleport) return;
            setTimeout(() => {
                sourceToken.document.move([{ x: gridPos.x, y: gridPos.y, ...(Number.isFinite(pos.elevation) && { elevation: pos.elevation }), action: data.options.moveAction ?? "displace" }], { animate: false, constrainOptions: { ignoreWalls: true, ignoreCost: true, ignoreTokens: true } });
            }, data.options.delayMove ?? 0);
        });

    };
}
