import { calcProject, PRESETS, cursorToDate } from './calc.js';
import { REGRESSION, verify } from './regression.js';
import { renderResult } from './result.js';
import { simulateStarts, renderSimulation } from './simulate.js';
import { readKmaCsv, compareActual, renderActual } from './actual.js';


const $ = id => document.getElementById(id);
// 로컬 날짜 기준 (toISOString은 한국시간에서 하루 밀릴 수 있음)
const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const r1 = x => Math.round(x * 10) / 10;
let DB, last, lastParams, lastActs;

function showError(msg) {
  $('err').textContent = msg;
  $('err').style.display = msg ? 'block' : 'none';
}

async function init() {
  const [holidays, weather, prep] = await Promise.all(
    ['holidays', 'weather', 'prep'].map(f => fetch(`data/${f}.json`).then(r => r.json())));
  DB = { holidays, weather, prep };

  $('station').innerHTML = Object.entries(weather.stations)
    .map(([k, v]) => `<option value="${k}">${v.name} (${k})</option>`).join('');
  $('prepType').innerHTML = prep.map((p, i) => `<option value="${i}">${p.type} (${p.days}일)</option>`).join('');
  $('prepType').onchange = () => ($('prepDays').value = prep[$('prepType').value].days);
  $('prepType').onchange();
  $('model').innerHTML = Object.entries(REGRESSION)
    .map(([k, v]) => `<option value="${k}">${v.label} (${v.rangeText})</option>`).join('');

  if (!$('start').value) $('start').value = `${new Date().getFullYear() + 1}-03-01`;

  addRow({ name: '토공사', direct: 40, preset: 'earth' });
  addRow({ name: '골조공사', direct: 150, preset: 'rcBldg' });
  addRow({ name: '마감공사', direct: 110, preset: 'indoor' });
}

function addRow(a = {}) {
  const opts = Object.entries(PRESETS)
    .map(([k, p]) => `<option value="${k}" ${k === a.preset ? 'selected' : ''}>${p.label}</option>`).join('');
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><input class="name" value="${a.name ?? ''}"></td>
    <td><input class="qty" type="number"></td>
    <td><input class="rate" type="number"></td>
    <td><input class="crew" type="number" value="1"></td>
    <td><input class="extra" type="number" value="0"></td>
    <td><input class="direct" type="number" value="${a.direct ?? ''}"></td>
    <td><select class="preset">${opts}</select></td>
    <td><button type="button" class="del">삭제</button></td>`;
  tr.querySelector('.del').onclick = () => tr.remove();
  $('acts').tBodies[0].appendChild(tr);
}

function readActs() {
  const rows = [...$('acts').tBodies[0].rows];
  if (!rows.length) throw new Error('공종을 1개 이상 추가하세요');
  return rows.map((tr, i) => {
    const v = c => parseFloat(tr.querySelector(c).value);
    const name = tr.querySelector('.name').value || `공종${i + 1}`;
    let workDays = v('.direct');
    if (Number.isNaN(workDays)) {
      if (!(v('.qty') > 0 && v('.rate') > 0 && v('.crew') > 0))
        throw new Error(`${name}: 수량·1일작업량·조수 또는 작업일수(직접)를 입력하세요`);
      workDays = v('.qty') / (v('.rate') * v('.crew')) + (v('.extra') || 0);
    }
    if (!(workDays > 0)) throw new Error(`${name}: 작업일수는 0보다 커야 합니다`);
    return { name, workDays, preset: tr.querySelector('.preset').value };
  });
}

function calc() {
  showError('');
  try {
    if (!DB) throw new Error('데이터를 아직 불러오지 못했습니다');
    if (!$('start').value) throw new Error('착공일을 입력하세요');
    const clean = +$('cleanDays').value;
    if (clean > 30) throw new Error('정리기간은 최대 30일입니다');
        lastActs = readActs();
    lastParams = {
      startDate: $('start').value, station: $('station').value,
      prepDays: +$('prepDays').value, cleanDays: clean,
      acts: lastActs, db: DB, dust: $('dust').checked, round: $('round').checked
    };
    last = calcProject(lastParams);

    render(last);
  } catch (e) { showError(e.message); console.error(e); }
}

function render(p) {
  renderResult(p);                       // 요약·타임라인·그래프·표 (result.js)
  $('verifyCard').hidden = false;
  $('verifyOut').innerHTML = '';

  // 산정 근거: 공종별 월별 A·B·C
  $('calcDetail').innerHTML = p.results.map(r => `<details><summary>${r.name} 월별 내역</summary>
    <div class="tbl-wrap"><table class="tbl">
    <tr><th>년월</th><th>A 기상</th><th>B 공휴일</th><th>C 중복</th><th>비작업일</th><th>반영 작업일</th><th>반영 비작업일</th></tr>
    ${r.log.map(l => `<tr><td>${l.y}.${l.m}</td><td>${r1(l.A)}</td><td>${l.B}</td><td>${r1(l.C)}</td>
      <td>${r1(l.N)}</td><td>${r1(l.work)}</td><td>${r1(l.non)}</td></tr>`).join('')}</table></div></details>`).join('');

    $('simCard').hidden = false;
  renderSimulation(simulateStarts(lastParams), +lastParams.startDate.slice(5, 7));
  $('actualCard').hidden = false;
  $('actualOut').innerHTML = '';


  const prep = lastParams.prepDays, clean = lastParams.cleanDays;
  const work = lastActs.reduce((s, a) => s + Math.ceil(a.workDays), 0);
  const non = last.total - prep - clean - work;
  $('fPrep').textContent = prep + '일';
  $('fWork').textContent = work + '일';
  $('fClean').textContent = clean + '일';
  $('fNon').textContent = non + '일';
  $('fTotal').textContent = `= 총 ${last.total}일`;

  
  $('result').scrollIntoView({ behavior: 'smooth' });
}

function downloadCSV() {
  if (!last) return;
  const rows = [['공종', '착수', '완료', '작업일', '비작업일', '공사기간'],
    ...last.results.map(r => [r.name, fmt(cursorToDate(r.begin)), fmt(cursorToDate(r.end)),
      r1(r.workDays), r1(r.nonWork), r1(r.duration)]),
    [], ['준비기간', last.prepDays], ['정리기간', last.cleanDays], ['총 공사기간', last.total],
    ['준공 예정일', fmt(last.finish)]];
  const blob = new Blob(['\uFEFF' + rows.map(r => r.join(',')).join('\n')], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: '공사기간_산정.csv' });
  a.click();
}

function doVerify() {
  try {
    if (!last) throw new Error('먼저 공사기간을 계산하세요');
    const vars = { C: +$('vC').value, G: parseFloat($('vG').value), B: parseFloat($('vB').value), A: parseFloat($('vA').value) };
    const r = verify($('model').value, vars, last.prepDays, last.cleanDays, last.total);
    $('verifyOut').innerHTML = `회귀식 Y = ${r1(r.Y)}일 → 비교기준 B = ${r1(r.B)}일<br>
      산정값 A = ${last.total}일, 차이 ${r1(r.dev * 100)}% →
      <span class="${r.ok ? 'ok' : 'ng'}">${r.ok ? '적정 (±20% 이내)' : '재검토 필요 (±20% 초과)'}</span>`;
  } catch (e) { $('verifyOut').textContent = e.message; }
}

$('addRow').onclick = () => addRow();
$('calc').onclick = calc;
$('csv').onclick = downloadCSV;
$('verify').onclick = doVerify;
async function doActual() {
  try {
    if (!last) throw new Error('먼저 공사기간을 계산하세요');
    const file = $('csvFile').files[0];
    if (!file) throw new Error('ASOS 일자료 CSV 파일을 선택하세요');
    const data = await readKmaCsv(file);
    renderActual(compareActual(last, lastActs, data), { ...data, selected: lastParams.station });
  } catch (e) { $('actualOut').textContent = e.message; console.error(e); }
}
$('actualBtn').onclick = doActual;

init().catch(e => showError('데이터 불러오기 실패: ' + e.message));

// ===== AI 질의 =====
// 마크다운 변환 (링크는 새 탭)
DOMPurify.addHook('afterSanitizeAttributes', n => {
  if (n.tagName === 'A') { n.target = '_blank'; n.rel = 'noopener'; }
});
const renderMd = t => DOMPurify.sanitize(marked.parse(t ?? '', { breaks: true }));

// 파일 첨부 (최대 5개, 합계 10MB)
const MAX_FILES = 5, MAX_BYTES = 10 * 1024 * 1024;
const TEXT_EXT = /\.(txt|csv|md|json)$/i;
let aiFiles = [];

const readAs = (file, how) => new Promise((ok, ng) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result); fr.onerror = () => ng(fr.error);
  fr[how](file);
});
async function readText(file) {   // UTF-8로 읽고, 실패하면 EUC-KR(기상청 CSV)로 읽기
  const buf = await readAs(file, 'readAsArrayBuffer');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('euc-kr').decode(buf); }
}

async function addFiles(list) {
  for (const f of list) {
    const used = aiFiles.reduce((s, x) => s + x.size, 0);
    if (aiFiles.length >= MAX_FILES) { alert(`최대 ${MAX_FILES}개까지 첨부할 수 있습니다`); break; }
    if (used + f.size > MAX_BYTES) { alert(`${f.name}: 첨부 합계 10MB를 넘습니다`); continue; }
    if (TEXT_EXT.test(f.name)) {
      aiFiles.push({ name: f.name, size: f.size, kind: 'text', text: (await readText(f)).slice(0, 100000) });
    } else if (f.type.startsWith('image/') || f.type === 'application/pdf') {
      const url = await readAs(f, 'readAsDataURL');
      aiFiles.push({ name: f.name, size: f.size, kind: 'inline', mimeType: f.type, data: url.split(',')[1] });
    } else alert(`${f.name}: 지원하지 않는 형식입니다`);
  }
  renderFiles();
}

function renderFiles() {
  $('aiFiles').innerHTML = '';
  aiFiles.forEach((f, i) => {
    const el = Object.assign(document.createElement('span'), { className: 'ai-file', textContent: f.name });
    const x = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: '삭제' });
    x.onclick = () => { aiFiles.splice(i, 1); renderFiles(); };
    el.append(x);
    $('aiFiles').append(el);
  });
}

$('aiFile').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
const aiBox = document.querySelector('.ai-box');
aiBox.ondragover = e => { e.preventDefault(); aiBox.classList.add('drag'); };
aiBox.ondragleave = () => aiBox.classList.remove('drag');
aiBox.ondrop = e => { e.preventDefault(); aiBox.classList.remove('drag'); addFiles([...e.dataTransfer.files]); };

function collectContext() {
  const acts = [...$('acts').tBodies[0].rows].map(tr => {
    const g = c => tr.querySelector(c).value;
    return {
      공종명: g('.name'), 수량: g('.qty'), '1일작업량': g('.rate'), 조수: g('.crew'),
      추가일수: g('.extra'), '작업일수(직접)': g('.direct'),
      기상조건: tr.querySelector('.preset').selectedOptions[0]?.text ?? ''
    };
  });
  const ctx = {
    기본조건: {
      관측지점: $('station').selectedOptions[0]?.text, 착공일: $('start').value,
      준비기간유형: $('prepType').selectedOptions[0]?.text, 준비기간: $('prepDays').value,
      정리기간: $('cleanDays').value,
      미세먼지반영: $('dust').checked, 월비작업일반올림: $('round').checked
    },
    공종입력: acts
  };
  if (last) ctx.산정결과 = {
    총공사기간: last.total, 준공예정일: fmt(last.finish),
    준비기간: last.prepDays, 정리기간: last.cleanDays,
    공종별: last.results.map(r => ({
      공종: r.name, 착수: fmt(cursorToDate(r.begin)), 완료: fmt(cursorToDate(r.end)),
      작업일: r1(r.workDays), 비작업일: r1(r.nonWork), 기간: r1(r.duration)
    })),
    회귀식검증: $('verifyOut').textContent || '미실시'
  };
  return JSON.stringify(ctx, null, 1);
}

$('aiAsk').onclick = async () => {
  const question = $('aiQ').value.trim();
  if (!question) return;
  const files = aiFiles;
  $('aiAsk').disabled = true;
  $('aiA').classList.add('loading');
  $('aiA').textContent = files.length ? `첨부 ${files.length}개 분석 중...` : '답변 생성 중...';
  try {
    const context = collectContext();
    const r = await fetch('/api/ask', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, context, files })
    });
    if (!r.ok && r.status !== 400) throw new Error(`서버 응답 ${r.status}`);
    const { answer } = await r.json();
    $('aiA').innerHTML = renderMd(answer);
    aiFiles = []; renderFiles();
    const log = JSON.parse(localStorage.aiLog || '[]');
    log.push({ time: new Date().toISOString(), question, files: files.map(f => f.name), context, answer });
    localStorage.aiLog = JSON.stringify(log);
  } catch (e) {
    $('aiA').textContent = '오류: ' + e.message;
  } finally {
    $('aiA').classList.remove('loading');
    $('aiAsk').disabled = false;
  }
};

$('aiLog').onclick = () => {
  const a = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([localStorage.aiLog || '[]'], { type: 'application/json' })),
    download: 'ai_질의기록.json'
  });
  a.click();
};

document.querySelectorAll('.chip').forEach(c => c.onclick = () => {
  $('aiQ').value = c.textContent; $('aiQ').focus();
});
$('aiQ').onkeydown = e => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('aiAsk').click(); }
};

