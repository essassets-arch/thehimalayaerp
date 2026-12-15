/* Isolated browser regression: test fixtures never enter the application bundle. */
const { build } = require('esbuild');
const { chromium } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

(async () => {
  const root = path.resolve(__dirname, '..', '..');
  const bundle = await build({
    stdin: { contents: "import React from 'react'; import {createRoot} from 'react-dom/client'; import Page from './frontend/modules/super-admin/pages/BusinessReportsPage.jsx'; createRoot(document.getElementById('root')).render(<Page/>);", resolveDir: root, loader: 'jsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', loader: { '.css': 'empty' },
    plugins: [{ name: 'isolated-transport', setup(builder) {
      builder.onResolve({ filter: /^@\/lib\/backendFetch$/ }, () => ({ path: 'test-transport', namespace: 'test' }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: "export async function backendFetch(url) { const res=await fetch(url); const data=await res.json(); if(!res.ok) throw new Error(data.message); return data; }" }));
    } }],
  });
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', req.url === '/app.js' ? 'application/javascript' : 'text/html');
    res.end(req.url === '/app.js' ? bundle.outputFiles[0].text : '<html><div id="root"></div><script src="/app.js"></script></html>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const winChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    browser = await chromium.launch({
      headless: true,
      ...(fsSync.existsSync(winChrome) ? { executablePath: winChrome } : {}),
    });
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    const columns = [{ key: 'id', label: 'Id', type: 'String' }, { key: 'amount', label: 'Amount', type: 'Decimal' }];
    const registers = [{ key: 'orders', title: 'Sales Orders', department: 'Sales & CRM', columns, scope: 'Recorded orders.' }, { key: 'employees', title: 'Employees', department: 'HR & Payroll', columns, scope: 'Current employee records.' }];
    let fail = false;
    const observed = [];
    await page.route('**/api/backend/super-admin/reports**', async route => {
      const url = new URL(route.request().url()); observed.push(url);
      if (fail) return route.fulfill({ status: 500, json: { message: 'Database unavailable' } });
      const result = { registers, sections: [{ key: 'sales', title: 'Sales', scope: 'Recorded data', metrics: [{ key: 'count', label: 'Orders', unit: 'Orders', value: 26 }] }], generatedAt: '2026-09-23T12:00:00Z', period: { label: 'All recorded dates' }, filters: { branches: [], customers: [], vendors: [], products: [] }, appliedFilters: {}, csv: { filename: 'summary.csv', content: 'Orders,26' } };
      await route.fulfill({ json: result });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.getByRole('heading', { name: 'Sales' }).waitFor();
    assert.equal(observed[0].searchParams.get('rangePreset'), 'ALL_TIME');
    assert.equal(await page.getByRole('heading', { name: 'Detailed Module Reports' }).count(), 0);
    const csvDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click();
    assert.match(await fs.readFile(await (await csvDownload).path(), 'utf8'), /Orders,26/);
    const pdfDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'All Displayed Summaries PDF', exact: true }).click();
    assert.equal((await fs.readFile(await (await pdfDownload).path())).subarray(0, 4).toString(), '%PDF');
    fail = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Unable to load centralized reports').waitFor();
    fail = false;
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByRole('heading', { name: 'Sales' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: All Time, Detailed Module Reports removed, CSV, PDF, error and retry.');
  } finally { if (browser) await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
