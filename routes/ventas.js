// routes/ventas.js - Modulo Ventas (Opcion B, aislado)
// Factory: recibe { authenticate, authorize } desde server.js (hoisted funcs)
const express = require('express');
const { supabaseAdmin } = require('../db');

module.exports = function createVentasRouter({ authenticate, authorize }) {
  const router = express.Router();

  const requireVentas = [authenticate, authorize(['SUPER_USUARIO', 'VENTAS'])];

  // Healthcheck (util al montar en Paso 4)
  router.get('/ping', ...requireVentas, async (req, res) => {
    let dbStatus = 'unknown';
    try {
      const { error } = await supabaseAdmin.from('v_productos').select('id').limit(1);
      dbStatus = error ? ('ERROR: ' + error.message) : 'OK';
    } catch (e) {
      dbStatus = 'ERROR: ' + e.message;
    }
    res.json({
      ok: true,
      module: 'ventas',
      role: req.user.role,
      email: req.user.email,
      db: dbStatus,
      ts: Date.now()
    });
  });

  return router;
};