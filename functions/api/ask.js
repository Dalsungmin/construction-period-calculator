const MODEL = 'gemini-3.5-flash-lite';
const SYSTEM = `당신은 건설공사 공사기간 산정 검토를 돕는 조언자입니다.
「적정 공사기간 확보를 위한 가이드라인」 관점에서, 제공된 입력 조건·산정 결과·첨부 파일을 근거로 답합니다.
확실하지 않은 기준은 추정이라고 밝히고, 한국어 마크다운(소제목·목록·표)으로 간결하게 작성합니다.`;

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8' }
});

export async function onRequestPost({ request, env }) {
  let body;
  try { body = await request.json(); } catch { return json({ answer: '요청 형식 오류' }, 400); }
  const { question, context = '', files = [] } = body;
  if (!question) return json({ answer: '질문을 입력하세요' }, 400);
  if (!Array.isArray(files) || files.length > 5) return json({ answer: '첨부는 최대 5개입니다' }, 400);

  const parts = [];
  for (const f of files) {
    if (f.kind === 'text') {
      parts.push({ text: `[첨부: ${f.name}]\n${String(f.text).slice(0, 100000)}` });
    } else if (f.kind === 'inline' && /^(image\/|application\/pdf$)/.test(f.mimeType)) {
      parts.push({ text: `[첨부: ${f.name}]` });
      parts.push({ inline_data: { mime_type: f.mimeType, data: f.data } });
    }
  }
  parts.push({ text: `[현재 화면 데이터]\n${context}\n\n[질문]\n${question}` });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts }]
      })
    });
  const data = await res.json();
  if (!res.ok) return json({ answer: `응답 오류: ${data.error?.message ?? res.status}` }, 400);

  const answer = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('').trim();
  return json({ answer: answer || '답변을 생성하지 못했습니다.' });
}
