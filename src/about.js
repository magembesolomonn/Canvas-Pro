'use strict';
const version = new URLSearchParams(location.search).get('version');
document.getElementById('version').textContent = 'Version ' + version;
document.getElementById('copyright').textContent = '© ' + new Date().getFullYear() + ' Canvas Pro';
