// Platform site (smartprop.ai): manages agencies. Everything here needs the platform admin.
import express from 'express';
export const platformApp = express.Router();
platformApp.get('/', (req, res) => res.redirect('/admin'));
platformApp.use((req, res) => res.status(404).json({ error: 'not found' }));
