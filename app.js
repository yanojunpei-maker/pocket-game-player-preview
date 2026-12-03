import { withJournalLock } from "./journal.js";
import { connect } from "./transport.js";
import { setScene, react, finishBirth, setPaused } from "./scene.js";
import { axes, stages } from "./content.js";

import { letters as lettersV1 } from "./letters-v1.js";

const slotPrefix = "pocket-game-player:save:v1:slot:";
const slots = [0, 1].map(i => slotPrefix + i);
const viewport = document.querySelector("#viewport");
const screen = document.querySelector("#screen");
const content = document.querySelector("#content");
const notice = document.querySelector("#notice");

const Action = { tick: 0, plant: 1, water: 2, birth: 3, name: 4, feed: 5, pet: 6, play: 7, farewell: 8, read: 9 };
const getSlots = () => slots.map(key => {
    const value = localStorage.getItem(key);
    if (value === null) return "";
    return value && !value.includes("\n") && !value.includes("\0") ? value : "invalid";
});
const now = () => Math.floor(Date.now() / 1000);
const timed = action => "act " + now() + " " + action;

let engine, view;
let page = "garden", selected = 0, openedLetter = 0;
let message = "", error = "";
let choices = [0, 0, 0, 0];
let round = 0;
let busy = false;
let refreshPending = false;

const errors = {
    "engine-unavailable": "エンジンに接続できません。起動を確認して再読み込みしてください。",
    "unsupported-save": "このセーブは別の形式です。対応する版を確認してください。",
    "corrupt-save": "読み込めるセーブがありません。保存内容は保持しています。",
    "conflicting-save": "同じ世代のセーブが競合しました。保存内容は保持しています。",
    "save-limit": "保存の上限に達しました。今の記録は保持しています。",
    "storage-failure": "保存できません。空き容量とブラウザの保存設定を確認してください。",
    "storage-conflict": "別のタブで保存が更新されました。タブを一つにして再操作してください。",
};
function displayNotice(text) { notice.textContent = text; }

function commitSlot(previous, index, value) {
    return withJournalLock(() => {
        if (getSlots().some((entry, i) => entry !== previous[i])) throw new Error("storage-conflict");
        localStorage.setItem(slots[index], value);
    });
}

async function execute(request) {
    const previous = getSlots();
    const response = await engine(previous, request);
    if (response.error) throw new Error(response.error);
    if (response.write) await commitSlot(previous, response.write.slot, response.write.data);
    return response;
}

async function send(request, after, repaint = true) {
    if (busy || !engine) return false;
    busy = true;
    try {
        const response = await execute(request);
        const old = view;
        view = response.view;
        error = "";
        if (response.recovered) displayNotice("ひとつ前のセーブを復元しました。直前の操作が戻ることがあります。");
        else if (repaint) displayNotice("");
        if (response.result >= 2) {
            displayNotice("状態が更新されました。画面を確認してもう一度操作してください。");
        } else if (after) {
            after(response);
        }
        if (repaint || old?.phase !== view.phase || old?.stage !== view.stage || old?.active?.id !== view.active?.id) {
            if (!repaint) page = "garden";
            render();
        }
        return response.result < 2;
    } catch (failure) {
        const failureText = errors[failure.message] || (failure instanceof DOMException
            ? errors["storage-failure"] : errors["engine-unavailable"]);
        if (!view || failure.message.endsWith("-save")) {
            error = failureText;
            render();
        }
        displayNotice(failureText);
        return false;
    } finally {
        busy = false;
        if (refreshPending) {
            refreshPending = false;
            void send("inspect", () => go("garden"));
        }
    }
}

function act(action, args = "", after = () => {}) {
    return send(timed(action + (args ? " " + args : "")), after);
}

function el(tag, text, classes) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (classes) node.className = classes;
    return node;
}

function button(label, handler, id, classes) {
    const node = el("button", label, classes);
    node.type = "button";
    if (id) node.dataset.testid = id;
    node.addEventListener("click", handler);
    return node;
}

function controls(...buttons) {
    const node = el("div", "", "controls");
    node.append(...buttons);
    return node;
}
function go(next) {
    page = next;
    message = "";
    render();
}

function home() { return button("にわに もどる", () => go("garden"), "garden", "home wide"); }
function nickname(child) { return child?.name || "にわのこ"; }
function panel(header, subtitle, full) {
    const node = el("section", "", full ? "panel page" : "panel");
    node.append(el("h1", header), el("p", subtitle, "message"));
    content.append(node);
    return node;
}
function openAlbum() { return button("おもいで", () => go("album"), "album", "home wide"); }
function responseMessage(text, clip) {
    return () => { message = text; if (clip) react(clip); };
}

function renderGarden() {
    const child = view.active;
    if (!child) {
        panel("たねを みつけたよ", "にわに うえて みよう。").append(controls(
            button("たねを えらぶ", () => go("choices"), "choose", "primary wide"), openAlbum()));
    } else if (view.phase === 1 || view.phase === 2) {
        const ready = view.phase === 2;
        panel(ready ? "もうすぐ あえるよ" : "おおきく なあれ", message ||
            (ready ? "めが でたよ！" : "たねが にわで ねむっているよ。")).append(controls(
            ready ? button("うまれる", () => go("birth"), "birth", "primary wide")
                : button("おみず", () => act(Action.water, child.id, responseMessage("ごくごく。ありがとう！")),
                    "water", "wide"),
            openAlbum()));
    } else {
        const ready = view.phase === 4;
        const section = panel(nickname(child), message || (ready ? "みおくりを まってるよ。"
            : stages[view.stage] || "いっしょに あそぼう。"));
        const actions = [
            button("ごはん", () => act(Action.feed, child.id, responseMessage("もぐもぐ。おいしいね！", "feed")), "feed"),
            button("なでる", () => act(Action.pet, child.id, responseMessage("ふふっ、くすぐったい！", "pet")), "pet"),
            button("あそぶ", () => { round = 0; go("play"); }, "play"),
            button("てがみ", () => { selected = child.id; go("letters"); }, "letters"),
        ];
        if (ready) actions.push(button("みおくり", () => go("farewell"), "farewell", "primary compact"));
        if (!child.named) actions.push(button("なまえ", () => go("name"), "name", "compact"));
        const album = openAlbum();
        if (actions.length === 5) album.classList.remove("wide");
        actions.push(album);
        section.append(controls(...actions));
    }
}

function renderChoices() {
    const grid = controls(...axes.map(([label, candidates, colors], index) => {
        const choice = choices[index];
        const next = button("", () => { choices[index] = (choice + 1) % 4; render(); }, "axis-" + index, "choice");
        next.append(el("span", label), el("b", candidates[choice]));
        if (colors) {
            const swatch = el("i");
            swatch.style.backgroundColor = colors[choice];
            next.append(swatch);
        }
        return next;
    }));
    panel("おもいでの たね", "おして すきなものを えらぼう。", true).append(grid, controls(
        button("うえる", () => act(Action.plant, [view.nextId, ...choices].join(" "),
            () => { page = "garden"; choices = [0, 0, 0, 0]; }), "plant", "primary wide"), home()));
}

function renderName(child) {
    const section = panel("なまえを つけよう", "８もじまで。あとからでも いいよ。", true);
    const input = el("input");
    input.setAttribute("aria-label", "なまえ");
    input.placeholder = "なまえ";
    input.autocomplete = "off";
    input.maxLength = 16; // UTF-16 limit. Validate Unicode scalar count on submit.
    const save = button("きめる", async () => {
        const name = input.value.trim();
        if ([...name].length > 8 || /[\u0000-\u001f\u007f-\u009f]/u.test(name)) {
            displayNotice("なまえは ８もじまでです。");
            return;
        }
        const encoded = [...new TextEncoder().encode(name)].map(byte => byte.toString(16).padStart(2, "0")).join("");
        await act(Action.name, child.id + " " + (encoded || "-"), () => { page = "garden"; });
    }, "save-name", "primary wide");
    input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing) save.click();
    });
    section.append(input, controls(save, button("あとで", () => go("garden"), "name-later", "home wide")));
}

function renderConfirm(child) {
    const birth = page === "birth";
    panel(birth ? "あいに いく？" : "みおくる？", birth ? "じゅんびが できたよ。"
        : "おもいでの アルバムに のこるよ。あとでも いいよ。", true).append(controls(
        button(birth ? "あいに いく" : "みおくる", () => act(birth ? Action.birth : Action.farewell, child.id, () => {
            if (birth) {
                page = "emerging";
                react("hatch", () => { page = "name"; render(); });
            }
            else { selected = child.id; page = "record"; }
        }), "confirm", "primary wide"), home()));
}

function renderPlay(child) {
    const target = (child.seed + round * 3) % 4;
    panel("ほし ひろい", round ? "きらっ！ つぎの ほしは どこ？" : "ひかる ほしを おしてね。", true)
        .append(controls(...Array.from({ length: 4 }, (_, index) => button(
            index === target ? "★" : "·", () => {
                if (index !== target) return;
                if (round === 2) void act(Action.play, child.id, () => {
                    page = "garden";
                    react("play");
                    message = "おほしさま、きれいだったね。";
                });
                else { ++round; render(); }
            }, index === target ? "star" : null))), controls(home()));
    content.querySelector(".controls").classList.add("board");
}

function renderArchive() {
    const child = view.album.find(item => item.id === selected);
    if (page === "record" && child) {
        panel(nickname(child), "おもいでの アルバム", true).append(
            el("p", "えほんの えは したくちゅう。", "note"),
            el("p", "おもいでの かけら　" + [...child.memories.toString(2)].filter(bit => bit === "1").length),
            controls(button("てがみ", () => go("letters"), "archive-letters", "primary wide"),
                button("アルバムに もどる", () => go("album"), "all-records", "compact wide"), home()));
        return;
    }
    const section = panel("おもいで", view.album.length ? "あいたい こを えらぼう。" : "ここに おもいでが のこるよ。", true);
    const list = controls(...view.album.slice().reverse().map(item =>
        button(nickname(item), () => { selected = item.id; go("record"); }, "record-" + item.id, "compact wide")));
    list.classList.add("list");
    section.append(list, controls(home()));
}

function renderLetters() {
    const child = view.active?.id === selected ? view.active : view.album.find(item => item.id === selected);
    if (!child) { go("garden"); return; }
    if (child.letterEdition !== 1) {
        panel("てがみ", "この てがみは しばらく まってね。", true).append(controls(home()));
        return;
    }
    const letters = lettersV1;
    if (page === "letter") {
        const [title, text] = letters[openedLetter];
        panel(title, nickname(child) + " より", true).append(el("p", text, "letter-body"), controls(
            button("てがみへ", () => go("letters"), "back-letters", "home wide")));
    } else {
        const section = panel("てがみ", nickname(child) + " から", true);
        const list = controls(...letters.flatMap(([title], index) => {
            const bit = 1 << index;
            if (!(child.letters & bit)) return [];
            const label = (child.read & bit ? "" : "✿ ") + title;
            return [button(label, () => act(Action.read, child.id + " " + index, () => {
                openedLetter = index;
                page = "letter";
            }), "letter-" + index, "compact wide")];
        }));
        list.classList.add("list");
        section.append(list, controls(...(view.active?.id === child.id ? [home()] : [
            button("アルバムに もどる", () => go("record"), "back-record", "compact wide"), home()])));
    }
}


function render() {

    const banner = el("p", "にわのこ", "banner");
    content.replaceChildren(banner);
    if (!view || error) {
        banner.textContent = "にわが ひらけないよ";
        panel("もういちど", "おとなの ひとに みてもらおう。").append(controls(
            button("よみなおす", () => location.reload(), "reload", "primary wide")));
        setScene(view, "error", engine);
        return;
    }
    if (page === "garden" && view.phase >= 3 && (!view.sprite?.[0] || view.stage !== "young")) {
        banner.textContent = "えは したくちゅう";
    }
    if (page === "choices") renderChoices();
    else if (page === "album" || page === "record") renderArchive();
    else if (page === "letters" || page === "letter") renderLetters();
    else if (view.active && page === "name") renderName(view.active);
    else if (view.active && (page === "birth" || page === "farewell")) renderConfirm(view.active);
    else if (view.active && page === "play") renderPlay(view.active);
    else if (page === "emerging") {
        panel("めが ひらくよ", "").append(controls(button("つぎへ", finishBirth, "skip-hatch", "primary wide")));
    } else renderGarden();
    setScene(view, page, engine);
}

function fit() {
    const maxWidth = Math.floor((document.documentElement.clientWidth - 28) / 172);
    const maxHeight = Math.max(2, Math.floor((innerHeight - 112) / 320));
    const scale = Math.max(1, Math.min(3, maxWidth, maxHeight));
    viewport.style.width = 172 * scale + "px";
    viewport.style.height = 320 * scale + "px";
    screen.style.transform = "scale(" + scale + ")";
}

addEventListener("resize", fit);
addEventListener("storage", event => {
    if (event.key && !slots.includes(event.key)) return;
    if (busy) refreshPending = true;
    else void send("inspect", () => { page = "garden"; });
});
document.querySelector("#pause-motion").onchange = event => setPaused(event.target.checked);
fit();
try {
    engine = await connect();
    await act(Action.tick);
    setInterval(() => {
        if (!document.hidden) void send(timed(Action.tick), undefined, false);
    }, 60000);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void send(timed(Action.tick), undefined, false);
    });
} catch {
    error = errors["engine-unavailable"];
    displayNotice(error);
    render();
}
