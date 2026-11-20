/*
 * DnD Open Table — shared browser JSON request client.
 * MIT License. No dependencies.
 *
 * Library and save adapters share the same timeout, JSON parsing and error
 * mapping. The only transport difference is that the library historically
 * sends content-type on every request, while saves send it only with a body.
 */
(function (global) {
  'use strict';

  const DnD = global.DnD || (global.DnD = {});

  function createJsonClient(options) {
    const opts = options || {};
    const label = String(opts.label || 'request');
    const makeError = typeof opts.makeError === 'function'
      ? opts.makeError
      : (message, status) => {
        const error = new Error(message);
        error.status = status;
        return error;
      };
    const alwaysJsonContentType = !!opts.alwaysJsonContentType;
    const requestedTimeout = Number(opts.timeoutMs);
    const defaultTimeout = Number.isFinite(requestedTimeout) && requestedTimeout > 0
      ? requestedTimeout
      : 20000;

    async function parseJson(res) {
      try {
        return await res.json();
      } catch {
        return null;
      }
    }

    async function request(method, url, body, timeoutMs) {
      const fn = typeof global.fetch === 'function' ? global.fetch : null;
      if (!fn) throw makeError('fetch is not available', 0);

      const requestOptions = { method, headers: { accept: 'application/json' } };
      if (body !== undefined || alwaysJsonContentType) {
        requestOptions.headers['content-type'] = 'application/json';
      }
      if (body !== undefined) requestOptions.body = JSON.stringify(body);

      // Bound every call so a hung server cannot block boot or saving forever.
      const controller = typeof global.AbortController === 'function' ? new global.AbortController() : null;
      let timer = null;
      let timedOut = false;
      if (controller) {
        requestOptions.signal = controller.signal;
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs || defaultTimeout);
      }

      let res;
      try {
        res = await fn(url, requestOptions);
      } catch (cause) {
        if (timedOut) throw makeError(`${label} request timed out`, 0);
        throw makeError(`${label} request failed: ${cause && cause.message ? cause.message : cause}`, 0);
      } finally {
        if (timer !== null) clearTimeout(timer);
      }

      const data = await parseJson(res);
      if (!res.ok) {
        const message = data && typeof data.error === 'string' && data.error
          ? data.error
          : `${label} request failed with HTTP ${res.status}`;
        throw makeError(message, res.status);
      }
      if (data === null) throw makeError(`${label} response is not valid JSON`, res.status);
      return data;
    }

    return { request };
  }

  DnD.createJsonClient = createJsonClient;
})(typeof globalThis !== 'undefined' ? globalThis : this);
