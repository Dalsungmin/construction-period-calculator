export async function onRequestPost({ request, env }) {
  const { question, context } = await request.json();
  if (!question || question.length > 2000)
    return Response.json({ answer: '질문이 비었거나 너무 깁니다.' }, { status: 400 });

  const r = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text:
          '너는 공사기간 산정 검증 보조자다. 값을 확정하지 말고, 단위·규격 불일치나 근거가 필요한 부분을 지적하고 확인할 점을 제시하라. 모르면 모른다고 답하라.' }] },
        contents: [{ parts: [{ text: `자료:\n${context}\n\n질문: ${question}` }] }]
      })
    });
  const data = await r.json();
  return Response.json({
    answer: data.candidates?.[0]?.content?.parts?.[0]?.text ?? '응답 오류: ' + (data.error?.message ?? '')
  });
}
