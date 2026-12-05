'use strict';
/**
 * consultancy-routes.js — B2B done-for-you consultancy intake (Israel, 2026-11-22:
 * "a consultancy side for businesses at the highest-priced tier — for people who want
 * us to do this for them, for their business, and run their businesses with agents").
 *
 *   POST /api/consultancy/intake -> { ok, id }   (public: the consultancy page form)
 *
 * Public on purpose: this is a lead form for businesses that are NOT signed in.
 * Spam guard = required fields + a honeypot field (`company_website`): a filled
 * honeypot is silently dropped with a fake-success response, so bots learn nothing.
 * Leads land in backend/data/consultancy-leads.json (JsonStore). NO price is quoted
 * anywhere in this flow — consultancy pricing is settled on a call, by design.
 * No money moves here; no Sparks; this stores a contact record only.
 */
const path = require('path');
const express = require('express');
const { JsonStore } = require('./lib/json-store');

// The honest service list: exactly the services in our stack / value-tools slate
// (dashboard partner panels + the Shaddai receptionist + the agent platform itself).
const SERVICES = [
  'ai-receptionist',   // answers calls/chat, captures leads, books calls
  'lead-finder',       // B2B prospect finding + outreach
  'site-chat',         // website chat agent trained on their business
  'review-engine',     // automatic review requests + replies
  'booked-and-paid',   // proposals, contracts, e-sign, payments in one link
  'content-autopilot', // long recordings -> captioned short clips, posted
  'custom-agents',     // agents/bots set up and run for their business
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX = { businessName: 120, contactName: 120, email: 160, phone: 40, details: 2000, callTime: 120 };

function clean(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }

/** Returns { lead } on success or { error } — pure, so tests can pin it directly. */
function validateIntake(body) {
  const b = body || {};
  const lead = {
    businessName: clean(b.businessName, MAX.businessName),
    contactName: clean(b.contactName, MAX.contactName),
    email: clean(b.email, MAX.email).toLowerCase(),
    phone: clean(b.phone, MAX.phone),
    services: Array.isArray(b.services) ? [...new Set(b.services.map((s) => String(s)))].filter((s) => SERVICES.includes(s)) : [],
    details: clean(b.details, MAX.details),
    callTime: clean(b.callTime, MAX.callTime),
  };
  if (!lead.businessName) return { error: 'business name is required' };
  if (!lead.contactName) return { error: 'contact name is required' };
  if (!lead.email && !lead.phone) return { error: 'an email or a phone number is required' };
  if (lead.email && !EMAIL_RE.test(lead.email)) return { error: 'that email does not look right' };
  if (lead.phone && lead.phone.replace(/[^\d]/g, '').length < 7) return { error: 'that phone number does not look right' };
  return { lead };
}

function makeRouter(opts) {
  opts = opts || {};
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, 'data'), 'consultancy-leads.json'), { leads: [] });
  const r = express.Router();
  r.use(express.json({ limit: '16kb' }));

  r.post('/intake', async (req, res) => {
    const b = req.body || {};
    // Honeypot: humans never see or fill `company_website`. Filled = bot -> drop
    // silently with a success-shaped response, store nothing.
    if (clean(b.company_website, 200)) return res.json({ ok: true, id: null });
    const { lead, error } = validateIntake(b);
    if (error) return res.status(400).json({ ok: false, error });
    try {
      const saved = await store.withLock(async (db) => {
        db.leads = db.leads || [];
        const rec = Object.assign({ id: 'cl_' + Date.now().toString(36) + '_' + db.leads.length.toString(36), at: new Date().toISOString(), status: 'new' }, lead);
        db.leads.push(rec);
        return rec;
      });
      return res.json({ ok: true, id: saved.id });
    } catch (e) {
      return res.status(500).json({ ok: false, error: 'could not save your request — please try again' });
    }
  });
  return r;
}

module.exports = { makeRouter, validateIntake, SERVICES };
