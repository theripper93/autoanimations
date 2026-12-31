
import { openAnimationMenu } from "../apps/DocumentMenu.js";
import { trafficCop }       from "../router/traffic-cop.js"
import AAHandler            from "../system-handlers/workflow-data.js";
import { debug }            from "../constants.js";
import { getRequiredData }  from "./getRequiredData.js";

export function systemHooks() {

    BaseWFRP4eItemSheet.DEFAULT_OPTIONS.window.controls.push({
        class: "aaItemSettings",
        icon: "fas fa-biohazard",
        action: "aaItemSettings",
        label: "A-A"
    });

    BaseWFRP4eItemSheet.DEFAULT_OPTIONS.actions.aaItemSettings = function () {
        openAnimationMenu(this.item);
    };
    
    Hooks.on("wfrp4e:rollWeaponTest", async (data, info) => {
        if (game.user.id !== info.user) { return }
        let compiledData = await getRequiredData({
            item: data.weapon,
            targets: compileTargets(data.context?.targets),
            tokenId: info.speaker?.token,
            actorId: info.speaker?.actor,
            workflow: data
        })
        compiledData.targets = data.context?.targets ? Array.from(data.context?.targets).map(token => canvas.tokens.get(token.token)) : [];
        runWarhammer(compiledData)
    });
    Hooks.on("wfrp4e:rollPrayerTest", async (data, info) => {
        if (data.result.outcome != "success" && game.settings.get('autoanimations', 'castOnlyOnSuccess')) { return }
        let compiledData = await getRequiredData({
            item: data.prayer,
            targets: compileTargets(data.context?._targets ?? data.context?.targets),
            tokenId: info.speaker?.token,
            actorId: info.speaker?.actor,
            workflow: data
        })
        runWarhammer(compiledData)
    });
    Hooks.on("wfrp4e:rollCastTest", async (data, info) => {
        if (game.user.id !== info.user) { return }
        if (data.result.castOutcome != "success" && game.settings.get('autoanimations', 'castOnlyOnSuccess')) { return }
        let compiledData = await getRequiredData({
            item: data.spell,
            targets: compileTargets(data.context?._targets ?? data.context?.targets),
            tokenId: info.speaker?.token,
            actorId: info.speaker?.actor,
            workflow: data
        })
        runWarhammer(compiledData)
    });

    Hooks.on("wfrp4e:rollTraitTest", async (data, info) => {
        if (game.user.id !== info.user) { return }
        let compiledData = await getRequiredData({
            item: data.trait,
            targets: compileTargets(data.context?.targets),
            tokenId: info.speaker?.token,
            actorId: info.speaker?.actor,
            workflow: data
        })
        runWarhammer(compiledData)
    });
    Hooks.on("wfrp4e:rollTest", async (data, info) => {
        if (info && game.user.id !== info.user) { return }
        const item = getRollItem(data, info);
        if (!item) { return }
        const speaker = info?.speaker ?? data.context?.speaker;
        let compiledData = await getRequiredData({
            item,
            targets: compileTargets(data.context?.targets),
            tokenId: speaker?.token,
            actorId: speaker?.actor,
            workflow: data
        })
        runWarhammer(compiledData)
    });
    
    Hooks.on("createRegion", async (template, data, userId) => {
        if (userId !== game.user.id) { return };
        if (template.flags?.wfrp4e?.itemuuid) {
            const flags = template.flags.wfrp4e;
            const input = await getRequiredData({itemUuid: flags.itemuuid, templateData: template, workflow: template, isTemplate: true});
            input.item ||= game.messages.get(flags.messageId)?.system?.test?.item;
            if (!input.item) {
                return;
            }
            const handler = await AAHandler.make(input)
            await trafficCop(handler);
        } else if (template.flags?.wfrp4e?.effectData) {
            const item = await fromUuid(template.flags.wfrp4e.effectData.system.sourceData.item)
            const effect = item.effects.get(template.flags.wfrp4e.effectData._id);
            const input = await getRequiredData({itemUuid: effect.parent.uuid, templateData: template, workflow: template, isTemplate: true});
            if (!input.item) {
                return;
            }
            const handler = await AAHandler.make(input)
            if (handler.templateData?.flags?.wfrp4e?.effectData && handler.animationData?.primary?.options) {
                handler.templateData.hidden = true;
            }
            await trafficCop(handler);
            await template.update({visibility: CONST.REGION_VISIBILITY.GAMEMASTER});
        } else if (template.flags?.wfrp4e?.auraToken) {
            const effectUuid = template.flags.wfrp4e.effectUuid;
            const effect = await fromUuid(effectUuid)
            const input = await getRequiredData({itemUuid: effect.parent.uuid, templateData: template, workflow: template, isTemplate: true});
            if (!input.item) {
                return;
            }
            const handler = await AAHandler.make(input)
            await trafficCop(handler);
        }
    });

    Hooks.on("AutomatedAnimations-WorkflowStart", onWorkflowStart);
}

function getRollItem(data, info) {
    const onlyOnSuccess = game.settings.get("autoanimations", "castOnlyOnSuccess");
    const success = data.result.outcome === "success";
    if (info) return !onlyOnSuccess || success ? data.skill : null;
    if (!game.wfrp5e?.tests) return;

    switch (data.context?.rollClass) {
        case "WeaponTest5e":
        case "TraitTest5e":
            return data.item;
        case "CastTest5e":
            return !onlyOnSuccess || data.result.castSuccess ? data.item : null;
        case "PrayerTest5e":
            return !onlyOnSuccess || success ? data.item : null;
        case "SkillTest5e":
        case "ChannellingTest5e":
            return data.context.skill && (!onlyOnSuccess || success) ? data.skill : null;
    }
}

function onWorkflowStart(clonedData, animationData) {
    if (clonedData.activeEffect?.constructor.name == "Boolean" && clonedData.activeEffect && animationData) { // item is ActiveEffect
        let effect = clonedData.item;
        if (effect.system.transferData.type == "aura" && effect.flags.autoanimations?.activeEffectType == "aura") {
            let radius = clonedData.system.transferData.area.radius
            animationData.primary.options.size = radius;
        }
        else if (effect.system.transferData.type == "document" && effect.system.transferData.area.aura.transferred && effect.flags.autoanimations?.activeEffectType == "aura") {
            clonedData.stopWorkflow = true;
        }
    }
    else if (clonedData.activeEffect?.constructor.name == "EffectWfrp4e" && clonedData.activeEffect?.system.transferData.type == "aura" && animationData) { // item is item. 
        if (clonedData.activeEffect.flags?.autoanimations.activeEffectType == "aura") {
            animationData.primary.options.size = clonedData.activeEffect.system.transferData.area.radius;
        }
    }
}

async function runWarhammer(data) {
    if (!data.item) { return; }
    const handler = await AAHandler.make(data)
    await trafficCop(handler);
}

function compileTargets(targets) {
    if (!targets) { return []; }
    return Array.from(targets).map(token => canvas.tokens.get(token.token));
}
