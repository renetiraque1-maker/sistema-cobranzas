'use strict';

// DOM simulado mínimo para ejecutar public/js/app.js en Node sin navegador.
// No es un navegador completo: solo cubre lo que usan las funciones de render
// que se prueban (getElementById, innerHTML, appendChild, listeners básicos).

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function crearElemento(id) {
  const el = {
    id,
    value: '',
    textContent: '',
    innerText: '',
    style: {},
    className: '',
    options: [],
    dataset: {},
    children: [],
    listeners: {},
    _innerHTML: '',
    classList: {
      add() {}, remove() {}, toggle() {}, contains() { return false; }
    },
    addEventListener(tipo, fn) { (el.listeners[tipo] || (el.listeners[tipo] = [])).push(fn); },
    removeEventListener() {},
    appendChild(hijo) { el.children.push(hijo); return hijo; },
    insertBefore() {},
    contains() { return true; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getAttribute() { return null; },
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    select() {},
    reset() {},
    scrollTo() {}
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return el._innerHTML; },
    set(v) {
      el._innerHTML = String(v);
      if (el._innerHTML === '') el.children = [];
    }
  });
  return el;
}

function cargarApp() {
  const root = path.resolve(__dirname, '..', '..');
  const codigo = fs.readFileSync(path.join(root, 'public', 'js', 'app.js'), 'utf8');

  const elementos = new Map();
  const documentoListeners = {};
  const alertas = [];
  const fetchCalls = [];
  let fetchHandler = async () => ({ ok: true, status: 200, json: async () => ({}) });

  function getElementById(id) {
    if (!elementos.has(id)) elementos.set(id, crearElemento(id));
    return elementos.get(id);
  }

  const documentObj = {
    getElementById,
    querySelector(selector) {
      // Solo usado por funciones que no se ejercitan aquí; devuelve algo inofensivo.
      return getElementById('__query__' + selector);
    },
    querySelectorAll() { return []; },
    createElement(tag) { return crearElemento('__created__' + tag + '_' + Math.random()); },
    addEventListener(tipo, fn) { (documentoListeners[tipo] || (documentoListeners[tipo] = [])).push(fn); },
    removeEventListener() {},
    body: { appendChild() {} }
  };

  const localStorage = {
    getItem() { return null; },
    setItem() {},
    removeItem() {}
  };

  const contexto = {
    document: documentObj,
    localStorage,
    console,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Intl,
    alert(mensaje) { alertas.push(String(mensaje)); },
    confirm() { return true; },
    fetch(url, options) {
      fetchCalls.push({ url: String(url), options });
      return fetchHandler(String(url), options || {});
    },
    supabase: {
      createClient() {
        return {
          auth: {
            async getSession() { return { data: { session: { access_token: 'token-de-prueba' } } }; },
            async getUser() { return { data: { user: { id: 'usuario-de-prueba' } }, error: null }; },
            async signOut() {}
          }
        };
      }
    },
    location: { href: '', replace() {} },
    onload: null,
    jspdf: null
  };
  // En un navegador window === globalThis; las funciones se buscan sin prefijo.
  contexto.window = contexto;
  contexto.document = documentObj;
  contexto.localStorage = localStorage;

  vm.createContext(contexto);
  vm.runInContext(codigo, contexto, { filename: 'public/js/app.js' });

  return {
    contexto,
    getElementById,
    documentoListeners,
    alertas,
    fetchCalls,
    setFetchHandler(fn) { fetchHandler = fn; },
    ejecutar(codigoJs) { return vm.runInContext(codigoJs, contexto); },
    dispararDomContentLoaded() {
      for (const fn of documentoListeners.DOMContentLoaded || []) fn();
    }
  };
}

module.exports = { cargarApp, crearElemento };
