(function () {
  'use strict';
  const report = error => { document.getElementById('error').textContent = String(error?.message ?? error); };
  const renderer = MiraUiHost.createUiHost(document, document.getElementById('mount'), report);
  let app;
  const services = MiraEffects.rpcServices('./ledger.php', MiraRpcBindings, 10000, MiraRpcTypes);
  const quote = MiraQuoteClientProgram();
  const host = Object.freeze({
    quoteRequest: quote.defaultRequest,
    quoteComplete(message) {
      // The scheduler supplies the envelope; rpcService already validates the wire.
      if (message.type !== 'quote reply' || message.id !== 1)
        throw Error('Invalid quote reply envelope');
      if (message.ok === true && MiraEffects.matchesType(message.value, MiraRpcTypes['ledger.quote'].result))
        return quote.success(message.value);
      if (message.ok === false && typeof message.error === 'string') return quote.failure(message.error);
      throw Error('Invalid quote reply envelope');
    },
    start(spec) { app = MiraEffects.createApp(renderer, spec, services, report); },
    send(message) { return app.dispatch(message); }
  });
  try { MiraFullstackLedgerProgram(host); app.dispatch({type:'load'}); }
  catch (error) { report(error); }
  window.addEventListener('pagehide', event => { if (!event.persisted) app?.stop(); });
})();
