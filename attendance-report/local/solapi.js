// 브라우저 저장 방식에서는 카카오 알림톡을 보내지 않습니다.
// (발송 비밀키를 브라우저에 둘 수 없습니다 — 서버와 솔라피 연결이 필요합니다)
export const TPL = {};
export function solapiPfId() { return ""; }
export function solapiConfigured() { return false; }
export async function sendAlimtalk() { return { skipped: true, reason: "미설정" }; }
