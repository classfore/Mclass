// 학생·출결 데이터를 Supabase 대신 **이 브라우저에** 저장하게 해주는 연결 파일.
//
// config.js 의 storage 가 "browser" 일 때만 움직입니다.
// 화면이 /api/attendance 같은 주소를 부르면 인터넷으로 보내지 않고,
// 서버와 **똑같은 코드**(lib/*-handler.js)를 브라우저 안에서 돌려 답합니다.
(function () {
  if ((window.APP_CONFIG || {}).storage !== "browser") return;
  window.LOCAL_STORE = true;

  // 서버 코드 중 DB·알림톡 부분만 브라우저용으로 바꿔 끼웁니다.
  window.process = window.process || { env: {} };
  var map = document.createElement("script");
  map.type = "importmap";
  map.textContent = JSON.stringify({ imports: { "/lib/db.js": "/local/db.js", "/lib/solapi.js": "/local/solapi.js" } });
  document.currentScript.after(map);

  var 처리 = {
    "/api/attendance": "/lib/attendance-handler.js",
    "/api/student": "/lib/student-handler.js",
    "/api/cron": "/lib/cron-handler.js",
  };
  var 원래fetch = window.fetch.bind(window);

  function 답(status, body) {
    return new Response(JSON.stringify(body), { status: status, headers: { "Content-Type": "application/json" } });
  }
  async function 부르기(path, method, query, body) {
    var handler = (await import(처리[path])).default;
    return new Promise(function (ok, no) {
      var code = 200;
      var res = {
        setHeader: function () { return res; },
        status: function (c) { code = c; return res; },
        json: function (b) { ok(답(code, b)); return res; },
      };
      Promise.resolve(handler({ method: method, query: query, body: body, headers: {} }, res)).catch(no);
    });
  }

  // 서버의 「새벽 자동 실행」 대신, 화면을 열어둔 동안 날짜가 바뀌면 한 번씩 오늘 기록을 깝니다.
  //   (없는 학생 것만 만들어서 여러 번 돌아도 안전합니다)
  var 한날 = "", 하는중 = null;
  function 오늘준비() {
    var d = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    if (한날 === d) return 하는중;
    한날 = d;
    var 돌리기 = function () { return 부르기("/api/cron", "GET", {}, {}); };
    // 창을 여러 개 열어도 한 번에 하나씩만
    하는중 = (navigator.locks ? navigator.locks.request("mclass-today", 돌리기) : 돌리기())
      .catch(function (e) { 한날 = ""; console.error("오늘 기록 준비 실패:", e); });
    return 하는중;
  }

  window.fetch = async function (input, init) {
    var url = new URL(typeof input === "string" ? input : input.url || String(input), location.href);
    if (url.origin === location.origin && url.pathname === "/api/import-notion")
      return 답(400, { error: "지금은 브라우저 저장 방식이라 노션 불러오기를 쓸 수 없어요. 학생 관리의 「붙여넣기 일괄등록」을 써주세요." });
    if (url.origin !== location.origin || !처리[url.pathname]) return 원래fetch(input, init);
    try {
      await 오늘준비();
      init = init || {};
      return await 부르기(url.pathname, (init.method || "GET").toUpperCase(),
        Object.fromEntries(url.searchParams), init.body ? JSON.parse(init.body) : {});
    } catch (e) {
      return 답(500, { error: String((e && e.message) || e) });
    }
  };

  // 브라우저가 공간이 모자랄 때 임의로 지우지 않게 부탁합니다 (거절될 수도 있습니다).
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  window.LocalStore = {
    exportAll: async function () { return (await import("/local/db.js")).exportAll(); },
    importAll: async function (d) { return (await import("/local/db.js")).importAll(d); },
  };
})();
