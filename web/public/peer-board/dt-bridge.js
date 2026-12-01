// DesignTree bridge for the Structural Peer Review dashboard (01 Dec 2026). The page
// was built for claude.ai and asks window.claude.use('db' | 'user' | 'downloads')
// for shared storage, the signed-in user and file saving. This file answers all
// three from /api/peer-board (same cookie login as DesignTree), so the review data
// is shared by the DT Peer Review team and the rights follow the user's role.
(function () {
  var API = '/api/peer-board';
  var POLL_MS = 8000;

  function call(method, url, body) {
    return fetch(url, {
      method: method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var e = new Error(data.message || 'Request failed (' + res.status + ')');
          e.code = res.status === 403 ? 'permission_denied' : res.status === 401 ? 'unauthenticated' : 'error_' + res.status;
          throw e;
        }
        return data;
      });
    });
  }

  var mePromise = call('GET', API + '/me');

  // Collection listeners, refreshed after every write and on a short poll so
  // other reviewers' changes show up without a reload.
  var listeners = [];
  function refresh(l) {
    return call('GET', API + '/col?name=' + encodeURIComponent(l.col)).then(function (d) {
      var key = JSON.stringify(d);
      if (!l.live || key === l.last) return;
      l.last = key;
      l.cb({ docs: d.docs.map(function (x) { return { id: x.id, exists: true, data: function () { return x.data; } }; }) });
    }, function (e) { if (l.live && l.err && l.last === undefined) l.err(e); });
  }
  function refreshAll() { return Promise.all(listeners.map(refresh)); }
  setInterval(function () { if (!document.hidden) refreshAll(); }, POLL_MS);

  function docRef(col, id) {
    function put(mode) {
      return function (data) { return call('PUT', API + '/doc', { col: col, id: id, data: data, mode: mode }).then(refreshAll); };
    }
    return {
      set: put('set'),
      update: put('update'),
      delete: function () { return call('DELETE', API + '/doc?col=' + encodeURIComponent(col) + '&id=' + encodeURIComponent(id)).then(refreshAll); },
    };
  }
  var db = {
    collection: function (col) {
      return {
        doc: function (id) { return docRef(col, id); },
        onSnapshot: function (cb, err) {
          var l = { col: col, cb: cb, err: err, live: true };
          listeners.push(l);
          refresh(l);
          return function () { l.live = false; listeners = listeners.filter(function (x) { return x !== l; }); };
        },
      };
    },
  };
  var user = {
    me: function () { return mePromise.then(function (m) { return { id: m.id, name: m.name }; }); },
    id: function () { return mePromise.then(function (m) { return m.id; }); },
    can: function (what) { return mePromise.then(function (m) { return what === 'data.write' ? !!m.canWrite : false; }); },
  };
  var downloads = {
    save: function (o) {
      var blob = o.data instanceof Blob ? o.data : new Blob([o.data]);
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = o.filename || 'download';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      return Promise.resolve({ status: 'saved' });
    },
  };

  window.claude = window.claude || {};
  window.claude.use = function (name) {
    if (name === 'db') return mePromise.then(function () { return db; }, function () { return null; });
    if (name === 'user') return mePromise.then(function () { return user; }, function () { return null; });
    if (name === 'downloads') return Promise.resolve(downloads);
    return Promise.resolve(null);
  };
})();
