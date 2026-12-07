(function () {
  'use strict';
  const report = error => { document.getElementById('error').textContent = String(error?.message ?? error); };
  const renderer = MiraUiHost.createUiHost(document, document.getElementById('mount'), report);
  let app;
  const services = MiraEffects.rpcServices('./ledger.php', MiraRpcClientBindings, 10000, MiraRpcTypes);
  const quote = MiraQuoteClientProgram();
  const host = Object.freeze({
    quoteCommand: quote.guiCommand,
    start(spec) { app = MiraEffects.createCommandApp(renderer, spec, services, report, MiraRpcCommandTags); },
    send(message) { return app.dispatch(message); }
  });
  try { MiraFullstackLedgerProgram(host); app.dispatch({type:'load'}); }
  catch (error) { report(error); }
  window.addEventListener('pagehide', event => { if (!event.persisted) app?.stop(); });
})();
