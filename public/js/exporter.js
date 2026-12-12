(function () {
  function safeName(name) {
    return String(name || 'challenge').replace(/[^a-z0-9_-]+/gi, '_');
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.exportResultsAsJpeg = function (res) {
    if (!res) return;
    const rows = res.participants || [];
    const width = 1080;
    const rowH = 68;
    const headerH = 220;
    const height = Math.max(460, headerH + rows.length * rowH + 90);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#fafafa';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(String(res.challengeName || 'Challenge Results'), 56, 86);

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '24px sans-serif';
    const meta = `Challenge-P2P  •  ${rows.length} Participants  •  ${new Date(res.finishedAt || Date.now()).toLocaleString()}`;
    ctx.fillText(meta, 56, 130);

    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, 165);
    ctx.lineTo(width - 56, 165);
    ctx.stroke();

    ctx.fillStyle = '#a1a1aa';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('RANK', 64, 202);
    ctx.fillText('PARTICIPANT', 180, 202);
    ctx.fillText('CORRECT', 680, 202);
    ctx.fillText('SCORE', 900, 202);

    rows.forEach((p, idx) => {
      const y = headerH + 26 + idx * rowH;
      ctx.fillStyle = idx % 2 === 0 ? '#18181b' : '#111114';
      ctx.fillRect(56, y - 34, width - 112, 56);

      ctx.fillStyle = '#fafafa';
      ctx.font = 'bold 25px sans-serif';
      ctx.fillText(p.disconnected ? '—' : `#${p.rank}`, 68, y);
      ctx.fillText(String(p.name || 'Student').slice(0, 26), 180, y);

      ctx.fillStyle = '#d4d4d8';
      ctx.font = '24px sans-serif';
      const acc = res.challengeType === 'quiz' ? (p.corrected ? 'Graded' : 'Pending') : `${p.correctCount || 0} / ${p.totalQuestions || res.totalQuestions || 0}`;
      ctx.fillText(acc, 680, y);

      ctx.fillStyle = p.disconnected ? '#ef4444' : '#ffffff';
      ctx.font = 'bold 25px sans-serif';
      const scoreTxt = p.disconnected ? 'Disconnected' : (res.challengeType === 'quiz' ? `${p.points || 0}/${p.totalMarks || res.totalMarks || 0}` : `${p.points || 0} pts`);
      ctx.fillText(scoreTxt, 900, y);
    });

    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    const filename = `${safeName(res.challengeName)}_results.jpg`;
    if ((window.AndroidBridge || window.DesktopBridge) && typeof (window.AndroidBridge || window.DesktopBridge).saveDownload === 'function') {
      const b64 = dataUrl.split(',')[1];
      (window.AndroidBridge || window.DesktopBridge).saveDownload(filename, 'image/jpeg', b64);
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      a.click();
    }
  };

  window.exportResultsAsPdf = function (res) {
    if (!res) return;
    const rows = res.participants || [];
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(res.challengeName)} - Results</title>
      <style>
        body{font-family:sans-serif;padding:28px;color:#111;max-width:860px;margin:auto;}
        h1{margin:0 0 6px;font-size:26px;}
        .sub{color:#555;font-size:13px;margin-bottom:20px;}
        table{width:100%;border-collapse:collapse;}
        th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #ddd;font-size:14px;}
        th{background:#f4f4f6;font-size:12px;text-transform:uppercase;color:#444;}
        .right{text-align:right;font-weight:bold;}
      </style></head><body>
      <h1>${esc(res.challengeName || 'Challenge Results')}</h1>
      <div class="sub">Challenge-P2P &bull; ${rows.length} Participants &bull; ${esc(new Date(res.finishedAt || Date.now()).toLocaleString())}</div>
      <table><thead><tr><th>Rank</th><th>Participant</th><th>Correct</th><th class="right">Score</th></tr></thead>
      <tbody>${rows.map(p => `<tr>
        <td>${p.disconnected ? '&mdash;' : '#' + p.rank}</td>
        <td>${esc(p.name)}</td>
        <td>${res.challengeType === 'quiz' ? (p.corrected ? 'Graded' : 'Pending') : `${p.correctCount || 0} / ${p.totalQuestions || res.totalQuestions || 0}`}</td>
        <td class="right">${p.disconnected ? 'Disconnected' : (res.challengeType === 'quiz' ? `${p.points || 0}/${p.totalMarks || res.totalMarks || 0}` : `${p.points || 0} pts`)}</td>
      </tr>`).join('')}</tbody></table></body></html>`;

    const title = `${safeName(res.challengeName)}_results`;
    if ((window.AndroidBridge || window.DesktopBridge) && typeof (window.AndroidBridge || window.DesktopBridge).printHtml === 'function') {
      (window.AndroidBridge || window.DesktopBridge).printHtml(title, html);
    } else {
      const w = window.open('', '_blank');
      if (w) {
        w.document.write(html);
        w.document.close();
        setTimeout(() => w.print(), 250);
      } else {
        window.print();
      }
    }
  };
})();