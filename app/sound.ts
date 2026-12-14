// 소리: 🔊 한국어 읽어 주기, ☕ 커피 내리는 소리, 🍽️ 먹고 마시는 소리(녹음 파일), 📳 진동벨 소리.
// 읽어 주기는 브라우저에 들어 있는 기능(Web Speech)이라 AI 찬스나 무료 사용량을 쓰지 않는다.
// 커피·진동벨 소리는 파일 없이 소리 파형(Web Audio)으로 직접 만든다.

// 글에서 한국어 부분만 골라낸다 (친구 답에는 외국어 설명과 한국어 문장이 섞여 있다)
const KOREAN = /[가-힣][가-힣0-9\s,.!?~'"]*[가-힣.!?]?/g;
export function koreanParts(text: string) {
  return (text.match(KOREAN) ?? []).map((s) => s.trim()).filter(Boolean);
}

// 연습할 말만 골라낸다: 친구는 배울 말 뒤에 "(KR: 발음)"을 붙인다 (예: 먹고 갈게요 (KR: meokgo galgeyo)).
// 한국어를 모두 이어 읽으면 앞의 다른 말이 붙어 나와서, 발음이 붙은 말만 하나씩 읽는다. 없으면 한국어 전부.
export function practiceParts(text: string) {
  const marked = [...text.matchAll(KOREAN)]
    .filter((m) => /^\s*\(KR:/.test(text.slice(m.index + m[0].length)))
    .map((m) => m[0].trim());
  return [...new Set(marked.length > 0 ? marked : koreanParts(text))];
}

// 🔊 한국어를 소리 내어 읽는다
// voice: "male"이면 남자 목소리를 찾는다(예: 엣지 InJoon). 없으면 기본 목소리 그대로 (억지로 낮추지 않는다)
// onEnd: 다 읽은 뒤에 할 일 (소리를 못 내는 브라우저면 바로 한다)
export function speak(text: string, voice?: "male", onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel(); // 읽던 것이 있으면 멈추고 새로 읽는다
  // 이모지(☕ 등)는 읽지 않게 한글, 숫자, 문장부호만 남긴다
  const clean = text.replace(/[^\p{Script=Hangul}0-9\s.,!?]/gu, "").trim();
  if (!clean) {
    onEnd?.();
    return;
  }
  withVoices(synth, () => {
    const u = koreanUtterance(synth, clean, voice);
    if (onEnd) u.onend = u.onerror = () => onEnd();
    playSoon(synth, u);
  });
}

// ⏳ 크롬은 목소리 목록을 늦게 불러온다. 목록이 비어 있을 때 읽으면 오래된 기계음이 나와서,
// 목록이 올 때까지 잠깐(최대 0.8초) 기다렸다가 읽는다.
// 기다리는 사이에 새로 읽으라고 하면 마지막 것만 읽는다 (여러 말이 줄줄이 겹쳐 나오지 않게)
let latest = 0;
function withVoices(synth: SpeechSynthesis, run: () => void) {
  const id = ++latest;
  if (synth.getVoices().length > 0) return run();
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    synth.removeEventListener("voiceschanged", go);
    if (id !== latest) return;
    synth.cancel();
    run();
  };
  synth.addEventListener("voiceschanged", go);
  setTimeout(go, 800);
}
// 페이지가 열리면 바로 목록을 불러오기 시작한다 (처음 누를 때 기다리지 않게)
if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.getVoices();

// 🛡️ 말이 중간에 끊기지 않게 하는 보호 장치 (크롬 대응)
// 1) 크롬은 읽는 도중에 말 객체(utterance)를 치워 버리면 말이 끊기고 "끝났다/낱말" 신호도 안 온다 → 읽는 동안 붙잡아 둔다.
// 2) 멈춤(cancel) 직후 바로 읽기(speak)를 하면 앞부분이 잘린다 → 잠깐(0.08초) 쉬었다가 읽는다.
// 3) 멈춘 말이 뒤늦게 보내는 "끝났다" 신호가 새 말의 형광펜을 지우지 않게, 지금 읽는 말(current)인지 확인한다.
const holding = new Set<SpeechSynthesisUtterance>();
let current: SpeechSynthesisUtterance | null = null;
let pending: { u: SpeechSynthesisUtterance; timer: ReturnType<typeof setTimeout> } | null = null;

function playSoon(synth: SpeechSynthesis, u: SpeechSynthesisUtterance) {
  // 아직 읽기 시작도 못 한 앞의 말이 있으면 버린다 (그 말의 "끝났다" 할 일은 그대로 실행해 준다)
  if (pending) {
    clearTimeout(pending.timer);
    const old = pending.u;
    pending = null;
    holding.delete(old);
    old.dispatchEvent(new Event("error"));
  }
  current = u;
  holding.add(u);
  const release = () => {
    holding.delete(u);
  };
  u.addEventListener("end", release);
  u.addEventListener("error", release);
  const timer = setTimeout(() => {
    pending = null;
    synth.speak(u);
  }, 80);
  pending = { u, timer };
}

// 한국어 목소리로 읽을 준비 (speak와 speakAlong이 같이 쓴다)
// voice: "male"이면 남자 목소리를 찾는다(예: 엣지 InJoon). 없으면 기본 목소리 그대로 (억지로 낮추지 않는다)
function koreanUtterance(synth: SpeechSynthesis, text: string, voice?: "male") {
  // 짧은 낱말(예: 벽, 꼬리)은 목소리가 너무 짧게 끊어 읽어서 어색하다: 마침표로 끝을 맺고 더 천천히 읽는다
  const syllables = (text.match(/\p{Script=Hangul}/gu) ?? []).length;
  const shortWord = syllables <= 3;
  const u = new SpeechSynthesisUtterance(shortWord && !/[.!?]$/.test(text) ? `${text}.` : text);
  u.lang = "ko-KR";
  // 너무 느리면 로봇처럼 늘어진다: 문장은 사람 대화처럼(0.95), 짧은 낱말만 조금 천천히(0.85)
  u.rate = shortWord ? 0.85 : 0.95;
  u.pitch = 1.02; // 아주 살짝 따뜻하게
  // 🗣️ 자연스러운 목소리를 먼저 고른다 (점수가 높은 것부터):
  // 아이폰 고음질 "유나(Yuna) Premium/Enhanced" > 크롬 "Google 한국의"·엣지 "선희(SunHi) Online (Natural)" > 아이폰 "유나" > 나머지(오래된 기계음)
  const koVoices = synth.getVoices().filter((v) => v.lang.startsWith("ko"));
  const score = (v: SpeechSynthesisVoice) =>
    /Premium/i.test(v.name) ? 4 : /Enhanced/i.test(v.name) ? 3 : /Google|Natural|Online/i.test(v.name) ? 2 : /Yuna/i.test(v.name) ? 1 : 0;
  const best = (list: SpeechSynthesisVoice[]) => list.reduce<SpeechSynthesisVoice | undefined>((a, v) => (!a || score(v) > score(a) ? v : a), undefined);
  const isMale = (v: SpeechSynthesisVoice) => /InJoon|\bmale\b|남/i.test(v.name);
  const male = voice === "male" ? best(koVoices.filter(isMale)) : undefined;
  const chosen = male ?? best(koVoices.filter((v) => !isMale(v))) ?? best(koVoices);
  if (chosen) u.voice = chosen;
  // 남자 목소리가 없는 컴퓨터(예: 크롬)에서도 목소리를 억지로 낮추지 않는다: 낮추면 괴물 목소리처럼 어색하다.
  // 점원 남자 목소리는 다음에 AI 음성 파일로 바꾼다
  return u;
}

// 🖍️ 낱말을 따라가며 읽기: 읽는 낱말 번호(0, 1, 2…)를 onWord로 알려 주고, 끝나면 onWord(-1).
// 브라우저가 "지금 이 낱말"을 알려 주면(boundary) 그것을 쓰고, 안 알려 주는 목소리면 글자 수로 시간을 어림한다.
// voice·onEnd는 speak와 같다 (점원은 남자 목소리, 내 대답은 다 말한 뒤 다음으로)
export function speakAlong(words: string[], onWord: (index: number) => void, voice?: "male", onEnd?: () => void) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  // 이모지는 읽지 않게 지우고, 낱말마다 읽을 글 안에서 어디서 시작하는지 적어 둔다
  const clean = words.map((w) => w.replace(/[^\p{Script=Hangul}0-9.,!?]/gu, ""));
  const starts: number[] = [];
  let text = "";
  clean.forEach((w) => {
    starts.push(text.length);
    text += w + " ";
  });
  if (!text.trim()) {
    onEnd?.();
    return;
  }

  withVoices(synth, () => speakWords(synth, text.trim(), clean, starts, onWord, voice, onEnd));
}

function speakWords(
  synth: SpeechSynthesis,
  text: string,
  clean: string[],
  starts: number[],
  onWord: (index: number) => void,
  voice?: "male",
  onEnd?: () => void,
) {
  const u = koreanUtterance(synth, text, voice);

  const timers: ReturnType<typeof setTimeout>[] = [];
  const stopGuess = () => timers.splice(0).forEach(clearTimeout);
  u.onstart = () => {
    // 어림잡기: 한 글자에 약 0.185초 + 낱말 사이 0.08초 (실제 Google 한국어 목소리 기록에 맞춤)
    let at = 0;
    clean.forEach((w, i) => {
      if (!w) return;
      timers.push(
        setTimeout(() => {
          if (current === u) onWord(i); // 멈춘 말의 낱말 신호는 무시
        }, at),
      );
      at += (w.replace(/[^\p{Script=Hangul}0-9]/gu, "").length || 1) * 185 + 80;
    });
  };
  u.onboundary = (e) => {
    if (e.name !== "word" || current !== u) return;
    stopGuess(); // 브라우저가 알려 주면 어림잡기는 그만
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1] <= e.charIndex) i++;
    onWord(i);
  };
  u.onend = u.onerror = () => {
    stopGuess();
    if (current === u) onWord(-1); // 멈춘 옛 말이 새 말의 형광펜을 지우지 않게
    onEnd?.();
  };
  playSoon(synth, u);
}

let ctx: AudioContext | null = null;
function audio() {
  if (typeof window === "undefined") return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// 하얀 소음(쉬익 소리의 재료)
function noise(ac: AudioContext, seconds: number) {
  const buf = ac.createBuffer(1, Math.floor(ac.sampleRate * seconds), ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  return src;
}

// ☕ 커피 내리는 소리: 낮게 웅웅거리는 기계 소리 + "치이익" 스팀 소리 (약 2.5초)
export function playCoffee() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;

  const hum = ac.createOscillator();
  hum.type = "sawtooth";
  hum.frequency.value = 95;
  const humFilter = ac.createBiquadFilter();
  humFilter.type = "lowpass";
  humFilter.frequency.value = 300;
  const humGain = ac.createGain();
  humGain.gain.setValueAtTime(0, t);
  humGain.gain.linearRampToValueAtTime(0.15, t + 0.2);
  humGain.gain.linearRampToValueAtTime(0.15, t + 2.1);
  humGain.gain.linearRampToValueAtTime(0, t + 2.5);
  hum.connect(humFilter).connect(humGain).connect(ac.destination);
  hum.start(t);
  hum.stop(t + 2.5);

  const steam = noise(ac, 2.5);
  const steamFilter = ac.createBiquadFilter();
  steamFilter.type = "bandpass";
  steamFilter.frequency.value = 3500;
  steamFilter.Q.value = 0.8;
  const steamGain = ac.createGain();
  steamGain.gain.setValueAtTime(0, t);
  steamGain.gain.linearRampToValueAtTime(0.4, t + 0.6);
  steamGain.gain.linearRampToValueAtTime(0.3, t + 1.8);
  steamGain.gain.linearRampToValueAtTime(0, t + 2.5);
  steam.connect(steamFilter).connect(steamGain).connect(ac.destination);
  steam.start(t);
}

// 🍽️ 먹고 마시는 소리: 컴퓨터로 만든 소리는 어색해서, 사람이 진짜로 먹으며 녹음한 파일을 튼다.
// 파일은 public/sfx/ (모두 OpenGameArt.org의 CC0: 누구나 무료, 출처 표시 없어도 됨)
// - swallow.flac: qubodup "Liquid Bottle Drink Set"
// - toast-crunch-1·2.ogg: cogitollc "Crunch sounds (burnt toast)"
// - bread-crunch.ogg: StarNinjas "7 Eating Crunches"
// - mouth-click-1·2.wav: qubodup "Button Click Sound Effect" (입으로 낸 딸깍 소리)
function playFile(src: string, times = 1, gap = 0, volume = 0.9) {
  if (typeof window === "undefined") return;
  for (let i = 0; i < times; i++) {
    setTimeout(() => {
      const a = new Audio(src);
      a.volume = volume;
      void a.play().catch(() => {});
    }, i * gap);
  }
}

// ☕ 마시는 소리: "꿀꺽"을 다섯 번 (사용자가 고름: 마시기 1번을 5번쯤)
export function playGulp() {
  playFile("/sfx/swallow.flac", 5, 380);
}

// 🍞 토스트: 탄 토스트를 깨무는 소리 두 가지를 번갈아 튼다
let toastTurn = 0;
export function playToast() {
  toastTurn = (toastTurn + 1) % 2;
  playFile(`/sfx/toast-crunch-${toastTurn + 1}.ogg`);
}

// 🥖 소금빵·크루아상: 토스트보다 덜 딱딱한 "바삭" 소리
export function playBread() {
  playFile("/sfx/bread-crunch.ogg");
}

// 🍰 케이크: 이가 살짝 닿는 "오물오물" 소리. 케이크는 바삭하지 않다.
// 입으로 낸 딸깍 소리 두 가지를 번갈아 네 번 (사용자가 고름: 2번과 4번 섞기)
export function playChew() {
  [1, 2, 1, 2].forEach((n, i) => setTimeout(() => playFile(`/sfx/mouth-click-${n}.wav`), i * 300));
}

// 📳 진동벨 소리: "띠리리리" 높은 소리가 빠르게 오르내린다 (약 0.8초)
// 💳 카드 단말기 "삑!" (카드를 꽂거나 휴대폰을 대면 한 번 짧게 울린다)
export function playBeep() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = "sine";
  osc.frequency.value = 2100;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.2, t);
  gain.gain.setValueAtTime(0.2, t + 0.14);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.2);
}

export function playBell() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  for (let i = 0; i < 8; i++) {
    const osc = ac.createOscillator();
    osc.type = "square";
    osc.frequency.value = i % 2 === 0 ? 1320 : 990;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.12, t + i * 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.1 + 0.09);
    osc.connect(gain).connect(ac.destination);
    osc.start(t + i * 0.1);
    osc.stop(t + i * 0.1 + 0.1);
  }
}
