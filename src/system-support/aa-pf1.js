import { trafficCop } from "../router/traffic-cop.js"
import AAHandler from "../system-handlers/workflow-data.js";
import { getRequiredData } from "./getRequiredData.js";

function getWeaponGroups(weaponGroups) {
    if (!weaponGroups) {
        return [];
    }
    if (Array.isArray(weaponGroups.names)) {
        return weaponGroups.names.filter(Boolean);
    }
    if (weaponGroups instanceof Set) {
        return [...weaponGroups].map((key) => pf1.config.weaponGroups?.[key] ?? key).filter(Boolean);
    }
    return [
        ...(weaponGroups.value || []).map((key) => pf1.config.weaponGroups?.[key]),
        ...(weaponGroups.custom || []),
    ].filter(Boolean);
}

export function systemHooks() {
    Hooks.on("createChatMessage", async (msg) => {
        if (msg.author?.id !== game.user.id) {
            return;
        }

        if (msg.speaker?.scene !== game.scenes.current?.id) {
            return;
        }

        const attacks = msg.system?.rolls?.attacks ?? msg.flags.pf1?.metadata?.rolls?.attacks;
        const itemId = (typeof msg.system?.item === "string" ? msg.system.item : msg.system?.item?.id)
            ?? msg.flags.pf1?.metadata?.item;
        const targets = msg.targets?.length
            ? msg.targets
            : (msg.flags.pf1?.metadata?.targets?.map((uuid) => fromUuidSync(uuid)?.object).filter(Boolean) ?? []);
        const templateRef = [...(msg.system?.templates ?? [])][0]
            ?? msg.system?.template
            ?? msg.flags.pf1?.metadata?.template;
        const templateData = templateRef?.includes?.(".") ? fromUuidSync(templateRef) : undefined;
        const templateDataId = templateRef && !templateRef.includes?.(".") ? templateRef : undefined;

        const data = {
            actor: msg.itemSource?.actor,
            actorId: msg.speaker?.actor,
            ammoId: attacks?.map((attack) => attack.ammo?.id).find(Boolean),
            itemId,
            item: msg.itemSource,
            targets,
            templateData,
            templateDataId,
            token: canvas.tokens.get(msg.speaker?.token),
            tokenId: msg.speaker?.token,
            workflow: msg,
        };
        const compiledData = await getRequiredData(data);

        const item = compiledData.item;
        if (!item) {
            return;
        }

        const actionId = (typeof msg.system?.action === "string" ? msg.system.action : msg.system?.action?.id)
            ?? msg.flags.pf1?.metadata?.action;
        const actionName = msg.actionSource?.name
            ?? msg.system?.action?.name
            ?? (actionId ? item.actions?.get(actionId)?.name : "");
        if (actionName) {
            compiledData.overrideNames.push(actionName);
        }

        if (item.type === "weapon" || item.type === "attack") {
            compiledData.extraNames.push(...(item.system.baseTypes || []));
            compiledData.extraNames.push(...getWeaponGroups(item.system.weaponGroups));
        }

        runPF1(compiledData);
    });
}

async function runPF1(requiredData) {
    const handler = await AAHandler.make(requiredData)
    trafficCop(handler);
}