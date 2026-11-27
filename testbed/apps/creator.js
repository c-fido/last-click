const express = require('express');
const { page } = require('../lib/views');
const { affiliateLink } = require('../lib/urls');

const app = express();

app.get('/', (req, res) => {
  res.send(page({
    site: 'creator',
    title: 'Tech With Casey: laptop review',
    body: `
<header><span class="brand">Tech With Casey</span><a href="/">Blog</a></header>
<main>
  <article class="card">
    <h1>I tested the UltraBook 14 for a month</h1>
    <p class="muted">Posted November 2026</p>
    <p>Short version: it's the best laptop I've used this year. Battery life is great,
       the keyboard is excellent and it stays cool under load.</p>
    <p>If you want one, buying through my link supports the channel at no extra cost to you:</p>
    <p><a id="creator-link" class="btn" href="${affiliateLink('CREATOR123')}">Buy the UltraBook 14 (my link)</a></p>
  </article>
  <article class="card">
    <h2>Second opinion</h2>
    <p>My friend Jordan reviewed it too. Here's their link:</p>
    <p><a id="creator-link-2" class="btn secondary" href="${affiliateLink('CREATOR456')}">Jordan's link</a></p>
  </article>
</main>`,
  }));
});

module.exports = app;
