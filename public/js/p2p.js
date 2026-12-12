(function () {
  const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
  const TRYSTERO_APP_ID = 'challenge-p2p-mesh-v2';
  const RTC_CFG = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  };

  function randomCode(len) {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < len; i++) out += CHARS[bytes[i] % CHARS.length];
    return out;
  }

  function genId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${randomCode(6).toLowerCase()}`;
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  // ---------------- USER IDENTITY ----------------
  function getProfile() {
    let p = readJson('cp2p_profile', null);
    if (!p || !p.userId) {
      p = {
        userId: randomCode(16),
        displayName: localStorage.getItem('studentName') || '',
        role: localStorage.getItem('lastRole') || '',
        nameHistory: [],
        createdAt: Date.now()
      };
      writeJson('cp2p_profile', p);
    }
    return p;
  }

  function saveProfile(p) {
    writeJson('cp2p_profile', p);
    if (p.role) localStorage.setItem('lastRole', p.role);
    if (p.displayName) localStorage.setItem('studentName', p.displayName);
    localStorage.setItem('studentId', p.userId);
    if (MeshTransport.initialized) MeshTransport.updateLiveMeta(p, MeshTransport.lastLiveMeta);
    return p;
  }

  function updateDisplayName(newName) {
    const clean = String(newName || '').trim().slice(0, 48);
    if (!clean) return null;
    const p = getProfile();
    if (!Array.isArray(p.nameHistory)) p.nameHistory = [];
    if (p.displayName && p.displayName !== clean) {
      p.nameHistory.unshift({ name: p.displayName, changedAt: Date.now() });
      p.nameHistory = p.nameHistory.slice(0, 20);
    }
    p.displayName = clean;
    return saveProfile(p);
  }

  function setRole(role) {
    const p = getProfile();
    p.role = role === 'teacher' ? 'teacher' : 'student';
    return saveProfile(p);
  }

  function importUserId(newId) {
    const clean = String(newId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 16) return null;
    const p = getProfile();
    p.userId = clean;
    return saveProfile(p);
  }

  // ---------------- LOCAL P2P DATA STORE ----------------
  const Store = {
    getChallenges: () => readJson('cp2p_challenges', []),
    saveChallenges: list => writeJson('cp2p_challenges', list),

    getArchived: () => readJson('cp2p_archived', []),
    saveArchived: list => writeJson('cp2p_archived', list),

    getDeleted() {
      const now = Date.now();
      const list = readJson('cp2p_deleted', []).filter(x => (now - (x.deletedAt || now)) < THIRTY_DAYS_MS);
      writeJson('cp2p_deleted', list);
      return list;
    },
    saveDeleted: list => writeJson('cp2p_deleted', list),

    getRoster: () => readJson('cp2p_roster', {}),
    saveRoster: obj => writeJson('cp2p_roster', obj),

    getGroups: () => readJson('cp2p_groups', []),
    saveGroups: list => writeJson('cp2p_groups', list),

    getBlocked: () => readJson('cp2p_blocked', {}),
    saveBlocked: obj => writeJson('cp2p_blocked', obj),

    getResults: () => readJson('cp2p_results', {}),
    saveResults: obj => writeJson('cp2p_results', obj),

    getNotifications: () => readJson('cp2p_notifs', []),
    saveNotifications: list => writeJson('cp2p_notifs', (list || []).slice(0, 100)),

    getStudentTeachers: () => readJson('cp2p_student_teachers', []),
    saveStudentTeachers: list => writeJson('cp2p_student_teachers', list),

    getStudentHistory: () => readJson('cp2p_student_history', []),
    saveStudentHistory: list => writeJson('cp2p_student_history', list),

    getSoloCache: () => readJson('cp2p_solo_cache', {}),
    saveSoloCache: obj => writeJson('cp2p_solo_cache', obj),

    getLiveSummary: () => readJson('cp2p_active_live_summary', null),
    getHostSnapshot: () => readJson('cp2p_active_host_snapshot', null),
    clearLiveState() {
      localStorage.removeItem('cp2p_active_live_summary');
      localStorage.removeItem('cp2p_active_host_snapshot');
    },

    exportAll() {
      return JSON.stringify({
        format: 'challenge-p2p-backup-v1',
        exportedAt: Date.now(),
        profile: getProfile(),
        challenges: this.getChallenges(),
        archived: this.getArchived(),
        deleted: this.getDeleted(),
        roster: this.getRoster(),
        groups: this.getGroups(),
        blocked: this.getBlocked(),
        results: this.getResults(),
        studentTeachers: this.getStudentTeachers(),
        studentHistory: this.getStudentHistory(),
        soloCache: this.getSoloCache()
      }, null, 2);
    },

    importAll(rawStr) {
      const d = JSON.parse(rawStr);
      if (!d || d.format !== 'challenge-p2p-backup-v1') throw new Error('Invalid Challenge-P2P backup file.');
      if (d.profile) saveProfile(d.profile);
      if (Array.isArray(d.challenges)) this.saveChallenges(d.challenges);
      if (Array.isArray(d.archived)) this.saveArchived(d.archived);
      if (Array.isArray(d.deleted)) this.saveDeleted(d.deleted);
      if (d.roster) this.saveRoster(d.roster);
      if (Array.isArray(d.groups)) this.saveGroups(d.groups);
      if (d.blocked) this.saveBlocked(d.blocked);
      if (d.results) this.saveResults(d.results);
      if (Array.isArray(d.studentTeachers)) this.saveStudentTeachers(d.studentTeachers);
      if (Array.isArray(d.studentHistory)) this.saveStudentHistory(d.studentHistory);
      if (d.soloCache) this.saveSoloCache(d.soloCache);
      return getProfile();
    },

    resetAllData() {
      [
        'cp2p_profile', 'cp2p_challenges', 'cp2p_archived', 'cp2p_deleted',
        'cp2p_roster', 'cp2p_groups', 'cp2p_blocked', 'cp2p_results',
        'cp2p_notifs', 'cp2p_student_teachers', 'cp2p_student_history', 'cp2p_solo_cache',
        'cp2p_active_live_summary', 'cp2p_active_host_snapshot'
      ].forEach(k => localStorage.removeItem(k));
    }
  };

  // ---------------- DUAL MESH TRANSPORT ----------------
  const seenMsgs = new Set();
  function markSeen(msgId) {
    if (!msgId) return true;
    if (seenMsgs.has(msgId)) return false;
    seenMsgs.add(msgId);
    if (seenMsgs.size > 2000) {
      const first = seenMsgs.values().next().value;
      seenMsgs.delete(first);
    }
    return true;
  }

  let trysteroModPromise = null;
  function loadTrystero() {
    if (!trysteroModPromise) {
      trysteroModPromise = import('https://esm.run/trystero').catch(() => null);
    }
    return trysteroModPromise;
  }

  const MeshTransport = {
    initialized: false,
    lastLiveMeta: {},
    listeners: new Set(),
    bc: null,
    nostrRooms: new Map(),

    hasNativeMesh() {
      return Boolean((window.AndroidBridge || window.DesktopBridge) && typeof (window.AndroidBridge || window.DesktopBridge).isMeshAvailable === 'function' && (window.AndroidBridge || window.DesktopBridge).isMeshAvailable());
    },

    init(profile, liveMeta = {}) {
      this.initialized = true;
      this.lastLiveMeta = liveMeta || {};

      if (this.hasNativeMesh()) {
        (window.AndroidBridge || window.DesktopBridge).meshSetIdentity(profile.userId, profile.displayName || 'User', JSON.stringify(this.lastLiveMeta));
        window.__onMeshPacket = raw => { try { this._deliverPacket(JSON.parse(raw)); } catch {} };
        window.__onMeshPeers = raw => {
          try {
            const peers = JSON.parse(raw);
            this.listeners.forEach(fn => fn('peers', peers));
          } catch {}
        };
      } else if (!this.bc && typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel('cp2p_mesh_bus');
        this.bc.onmessage = ev => { if (ev && ev.data) this._deliverPacket(ev.data); };
      }

      this.joinBrowserRoom(`u_${profile.userId}`);
    },

    updateLiveMeta(profile, liveMeta = {}) {
      this.lastLiveMeta = liveMeta || {};
      if (this.hasNativeMesh()) {
        (window.AndroidBridge || window.DesktopBridge).meshSetIdentity(profile.userId, profile.displayName || 'User', JSON.stringify(this.lastLiveMeta));
      }
    },

    async joinBrowserRoom(roomKey) {
      if (!roomKey) return this.nostrRooms.get(roomKey) || null;
      if (this.nostrRooms.has(roomKey)) return this.nostrRooms.get(roomKey);
      try {
        const mod = await loadTrystero();
        if (!mod || !mod.joinRoom) return null;
        if (this.nostrRooms.has(roomKey)) return this.nostrRooms.get(roomKey);

        const room = mod.joinRoom({ appId: TRYSTERO_APP_ID, identity: 'none', rtcConfig: RTC_CFG }, roomKey);
        const act = room.makeAction('pkt');
        let sendPkt, onMsg;
        if (Array.isArray(act)) { sendPkt = act[0]; onMsg = act[1]; }
        else { sendPkt = (data, target) => act.send(data, target); onMsg = fn => act.onMessage(fn); }

        onMsg(pkt => this._deliverPacket(pkt));

        const handleJoin = ctx => {
          const peerId = typeof ctx === 'string' ? ctx : (ctx && (ctx.peerId || ctx.userId));
          this.listeners.forEach(fn => fn('internet_peer_join', { roomKey, peerId, sendPkt }));
        };
        try { room.onPeerJoin(handleJoin, { replay: true }); }
        catch { room.onPeerJoin(handleJoin); }

        const entry = { room, sendPkt };
        this.nostrRooms.set(roomKey, entry);
        return entry;
      } catch {
        return null;
      }
    },

    leaveBrowserRoom(roomKey) {
      const entry = this.nostrRooms.get(roomKey);
      if (entry) {
        try { entry.room.leave(); } catch {}
        this.nostrRooms.delete(roomKey);
      }
    },

    _deliverPacket(pkt) {
      if (!pkt || !pkt.type) return;
      const myId = getProfile().userId;
      if (pkt.from === myId) return;
      if (pkt.to && pkt.to !== '*' && pkt.to !== myId) return;
      if (!markSeen(pkt.msgId)) return;
      this.listeners.forEach(fn => fn('packet', pkt));
    },

    send(toUserId, type, payload, targetRoomKey = null) {
      const profile = getProfile();
      const pkt = { msgId: genId('m'), from: profile.userId, to: toUserId || '*', ttl: 4, type, payload };
      markSeen(pkt.msgId);

      if (this.hasNativeMesh()) {
        (window.AndroidBridge || window.DesktopBridge).meshSend(JSON.stringify(pkt));
      } else if (this.bc) {
        try { this.bc.postMessage(pkt); } catch {}
      }

      if (targetRoomKey && this.nostrRooms.has(targetRoomKey)) {
        try { this.nostrRooms.get(targetRoomKey).sendPkt(pkt); } catch {}
      } else {
        this.nostrRooms.forEach(({ sendPkt }) => { try { sendPkt(pkt); } catch {} });
      }
    },

    getNearbyPeers() {
      if (!this.hasNativeMesh()) return [];
      try { return JSON.parse((window.AndroidBridge || window.DesktopBridge).getMeshPeers() || '[]'); } catch { return []; }
    },

    onEvent(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }
  };

  function buildSyncPayloadForStudent(sid, profile) {
    const roster = Store.getRoster();
    const entry = roster[sid];
    if (!entry) return null;

    const allRes = Store.getResults();
    const myQuizzes = [];
    for (const chId of Object.keys(allRes)) {
      const r = allRes[chId];
      if (r && r.challengeType === 'quiz') {
        const p = (r.participants || []).find(x => x.id === sid);
        if (p) {
          myQuizzes.push({
            challengeId: r.challengeId, challengeName: r.challengeName, teacherId: profile.userId,
            teacherName: profile.displayName || 'Teacher', finishedAt: r.finishedAt, corrected: Boolean(p.corrected),
            points: p.points || 0, totalMarks: p.totalMarks || r.totalMarks, totalQuestions: r.totalQuestions, quizQuestions: p.quizQuestions || []
          });
        }
      }
    }

    const groups = Store.getGroups().filter(g => Array.isArray(g.studentIds) && g.studentIds.includes(sid));
    const boards = [];
    const toBoard = (label, list) => ({
      teacherId: profile.userId, teacherName: label,
      mcq: [...list].sort((a, b) => (b.points || 0) - (a.points || 0)).map((s, i) => ({ rank: i + 1, studentId: s.studentId, name: s.name, score: s.points || 0 })),
      quiz: [...list].sort((a, b) => (b.quizMarks || 0) - (a.quizMarks || 0)).map((s, i) => ({ rank: i + 1, studentId: s.studentId, name: s.name, score: s.quizMarks || 0 }))
    });

    const allStudents = Object.values(roster);
    if (groups.length > 0) {
      groups.forEach(g => {
        const set = new Set(g.studentIds || []);
        boards.push(toBoard(`${profile.displayName || 'Teacher'} - ${g.name}`, allStudents.filter(s => set.has(s.studentId))));
      });
    } else {
      boards.push(toBoard(profile.displayName || 'Teacher', allStudents));
    }

    const activeLive = Store.getLiveSummary();
    let liveForStudent = null;
    if (activeLive && activeLive.isLive && (!activeLive.allowedStudentIds || activeLive.allowedStudentIds.includes(sid))) {
      liveForStudent = activeLive;
    }

    return {
      teacherId: profile.userId, teacherName: profile.displayName || 'Teacher',
      points: entry.points || 0, quizMarks: entry.quizMarks || 0,
      quizzes: myQuizzes, boards, live: liveForStudent
    };
  }

  function pushTeacherSyncToStudent(sid) {
    const profile = getProfile();
    const payload = buildSyncPayloadForStudent(sid, profile);
    if (payload) MeshTransport.send(sid, 'teacher_sync_data', payload);
  }

  function handlePassiveTeacherPacket(pkt, profile, onRosterUpdate) {
    const { from, type, payload } = pkt;
    if (!from) return false;
    const roster = Store.getRoster();
    const blocked = Store.getBlocked();

    if (type === 'student_register_teacher' || type === 'student_sync') {
      const sid = String(payload?.userId || from).trim();
      const sName = String(payload?.displayName || 'Student').trim().slice(0, 48);
      if (!sid) return true;

      if (blocked[sid]) { MeshTransport.send(sid, 'teacher_blocked', { teacherId: profile.userId }); return true; }

      if (!roster[sid]) {
        roster[sid] = { studentId: sid, name: sName, nameHistory: Array.isArray(payload?.nameHistory) ? payload.nameHistory : [], points: 0, quizMarks: 0, joinedAt: Date.now() };
      } else {
        roster[sid].name = sName;
        if (Array.isArray(payload?.nameHistory)) roster[sid].nameHistory = payload.nameHistory;
      }
      Store.saveRoster(roster);
      if (onRosterUpdate) onRosterUpdate();

      const syncData = buildSyncPayloadForStudent(sid, profile);
      if (syncData) MeshTransport.send(sid, 'teacher_sync_data', syncData);
      return true;
    }

    if (type === 'student_leave_teacher') {
      const sid = String(payload?.userId || from).trim();
      if (sid && roster[sid]) {
        delete roster[sid]; Store.saveRoster(roster);
        Store.saveGroups(Store.getGroups().map(g => ({ ...g, studentIds: (g.studentIds || []).filter(id => id !== sid) })));
        if (onRosterUpdate) onRosterUpdate();
      }
      return true;
    }
    return false;
  }

  let activeBgDaemon = null;

  function startTeacherDaemon(onRosterUpdate, onAutoPilotChange) {
    const profile = getProfile();
    if (profile.role !== 'teacher') return null;

    if (activeBgDaemon) {
      try { activeBgDaemon.destroy(); } catch {}
      activeBgDaemon = null;
    }

    const snap = Store.getHostSnapshot();
    let bgEngine = null;
    let unsub = null;

    if (snap && snap.challenge) {
      bgEngine = new HostEngine({
        challenge: snap.challenge,
        isPublic: snap.isPublic,
        groupId: snap.groupId,
        groupName: snap.groupName,
        allowedStudentIds: snap.allowedStudentIds,
        resumeSnapshot: snap,
        autoPilot: true
      }, (ev, payload) => {
        if (ev === 'game_finished' || ev === 'game_cancelled') {
          if (onAutoPilotChange) onAutoPilotChange(ev, payload);
        } else if (ev === 'host_state' && onRosterUpdate) {
          onRosterUpdate();
        }
      });
      bgEngine.start();
    } else {
      MeshTransport.init(profile, {});
      unsub = MeshTransport.onEvent((ev, data) => {
        if (ev === 'packet') handlePassiveTeacherPacket(data, profile, onRosterUpdate);
      });
    }

    const saveOnLeave = () => { if (bgEngine && !bgEngine.destroyed) bgEngine.exitTemporarily(); };
    window.addEventListener('pagehide', saveOnLeave);

    const handle = {
      getHostEngine: () => bgEngine,
      endActiveSession() {
        if (bgEngine) bgEngine.cancelSession();
        else Store.clearLiveState();
      },
      destroy() {
        window.removeEventListener('pagehide', saveOnLeave);
        if (unsub) unsub();
        if (bgEngine && !bgEngine.destroyed) bgEngine.exitTemporarily();
      }
    };
    activeBgDaemon = handle;
    return handle;
  }

  // ---------------- LIVE HOST ENGINE (TEACHER WITH 5-SECOND AUTO-PILOT COUNTDOWN) ----------------
  class HostEngine {
    constructor(config, onUIEvent) {
      this.config = config;
      this.onUIEvent = onUIEvent;
      this.profile = getProfile();
      const snap = config.resumeSnapshot || null;
      this.autoPilot = Boolean(config.autoPilot);
      this.autoPilotSecondsLeft = this.autoPilot && snap && snap.autoPilotSecondsLeft != null ? snap.autoPilotSecondsLeft : null;
      this.sessionId = snap ? snap.sessionId : genId('ses');
      this.publicCode = snap ? snap.publicCode : null;
      this.status = snap ? snap.status : 'lobby';
      this.questionIndex = snap ? (snap.questionIndex || 0) : 0;
      this.timeLeft = snap ? (snap.timeLeft || 0) : 0;
      this.questionStartedAt = snap ? (snap.questionStartedAt || Date.now()) : 0;
      this.participants = new Map(snap && Array.isArray(snap.participants) ? snap.participants.map(p => [p.id, p]) : []);
      this.currentAnswers = new Map(snap && Array.isArray(snap.currentAnswers) ? snap.currentAnswers : []);
      this.lastBreakdown = snap ? (snap.lastBreakdown || null) : null;
      this.lastLeaderboard = snap ? (snap.lastLeaderboard || null) : null;
      this.questionTimer = null;
      this.doubleAnimTimer = null;
      this.autoPilotTimer = null;
      this.lobbyBeaconTimer = null;
      this.unsubMesh = null;
      this.destroyed = false;
      this.liveMeta = null;
      this.startedAt = snap ? (snap.startedAt || Date.now()) : Date.now();
    }

    async start() {
      const ch = this.config.challenge;
      if (this.config.isPublic && !this.publicCode) {
        const bytes = new Uint32Array(1);
        crypto.getRandomValues(bytes);
        this.publicCode = String(100000 + (bytes[0] % 900000));
      }

      this.liveMeta = {
        isLive: true,
        sessionId: this.sessionId,
        teacherId: this.profile.userId,
        teacherName: this.profile.displayName || 'Teacher',
        challengeId: ch.id,
        challengeName: ch.name,
        challengeType: ch.challengeType || 'mcq',
        quizDuration: ch.quizDuration || 900,
        isPublic: Boolean(this.config.isPublic),
        publicCode: this.publicCode,
        allowedStudentIds: this.config.allowedStudentIds || null,
        status: this.status,
        startedAt: this.startedAt,
        beaconAt: Date.now()
      };

      MeshTransport.init(this.profile, this.liveMeta);
      this._saveSnapshot();

      this.joinUrl = this.config.isPublic ? `Public Mesh Code: ${this.publicCode}` : `Teacher Mesh ID: ${this.profile.userId}`;

      this.unsubMesh = MeshTransport.onEvent((ev, data) => {
        if (ev === 'packet') this._onPacket(data);
        else if (ev === 'internet_peer_join' && this.liveMeta && !this.destroyed) {
          this.liveMeta.beaconAt = Date.now();
          MeshTransport.send('*', 'host_live_beacon', this.liveMeta, data.roomKey);
        }
      });

      if (this.status === 'question' && this.timeLeft > 0) {
        this._resumeQuestionTimer();
      } else if (this.status === 'double_anim') {
        this._syncAll();
        this.doubleAnimTimer = setTimeout(() => {
          const q = ch.questions[this.questionIndex];
          this.status = 'question'; this.timeLeft = q?.duration || 20; this.questionStartedAt = Date.now();
          this._resumeQuestionTimer();
        }, 1800);
      } else {
        this._scheduleAutoPilotIfNeeded();
        this._syncAll();
      }

      await MeshTransport.joinBrowserRoom(`u_${this.profile.userId}`);
      if (this.publicCode) await MeshTransport.joinBrowserRoom(`room_${this.publicCode}`);
      MeshTransport.send('*', 'host_live_beacon', this.liveMeta);

      this.lobbyBeaconTimer = setInterval(() => {
        if (!this.destroyed && this.status === 'lobby' && this.liveMeta) {
          this.liveMeta.beaconAt = Date.now();
          MeshTransport.send('*', 'host_live_beacon', this.liveMeta, `u_${this.profile.userId}`);
        }
      }, 4000);
    }

    _scheduleAutoPilotIfNeeded() {
      clearInterval(this.autoPilotTimer);
      if (!this.autoPilot || this.destroyed) {
        this.autoPilotSecondsLeft = null;
        return;
      }
      if (this.status === 'breakdown' || this.status === 'leaderboard') {
        if (this.autoPilotSecondsLeft === null || this.autoPilotSecondsLeft <= 0) {
          this.autoPilotSecondsLeft = 5;
        }
        this._saveSnapshot();
        this.autoPilotTimer = setInterval(() => {
          if (this.destroyed || !this.autoPilot || (this.status !== 'breakdown' && this.status !== 'leaderboard')) {
            clearInterval(this.autoPilotTimer);
            return;
          }
          this.autoPilotSecondsLeft = Math.max(0, (this.autoPilotSecondsLeft || 0) - 1);
          this._saveSnapshot();
          this._broadcastStudents('tick', { timeLeft: this.timeLeft, autoPilotSecondsLeft: this.autoPilotSecondsLeft });
          if (this.autoPilotSecondsLeft <= 0) {
            clearInterval(this.autoPilotTimer);
            this.autoPilotSecondsLeft = null;
            this.nextStep();
          }
        }, 1000);
      } else {
        this.autoPilotSecondsLeft = null;
      }
    }

    _saveSnapshot() {
      if (this.destroyed || this.status === 'finished') return;
      writeJson('cp2p_active_live_summary', this.liveMeta);
      writeJson('cp2p_active_host_snapshot', {
        challenge: this.config.challenge,
        isPublic: this.config.isPublic,
        groupId: this.config.groupId || null,
        groupName: this.config.groupName || null,
        allowedStudentIds: this.config.allowedStudentIds || null,
        sessionId: this.sessionId,
        publicCode: this.publicCode,
        status: this.status,
        questionIndex: this.questionIndex,
        timeLeft: this.timeLeft,
        autoPilotSecondsLeft: this.autoPilotSecondsLeft,
        questionStartedAt: this.questionStartedAt,
        startedAt: this.startedAt,
        participants: Array.from(this.participants.values()),
        currentAnswers: Array.from(this.currentAnswers.entries()),
        lastBreakdown: this.lastBreakdown,
        lastLeaderboard: this.lastLeaderboard
      });
    }

    _updateLiveMetaStatus() {
      if (!this.liveMeta) return;
      this.liveMeta.status = this.status;
      this.liveMeta.beaconAt = Date.now();
      this._saveSnapshot();
      MeshTransport.updateLiveMeta(this.profile, this.liveMeta);
      MeshTransport.send('*', 'host_live_beacon', this.liveMeta);
    }

    exitTemporarily() {
      this._saveSnapshot();
      this._clearTimers();
      this.destroyed = true;
      if (this.unsubMesh) this.unsubMesh();
    }

    _onPacket(pkt) {
      if (this.destroyed || !pkt) return;
      if (handlePassiveTeacherPacket(pkt, this.profile, null)) return;

      const { from, type, payload } = pkt;
      const sid = String(payload?.userId || from).trim();
      if (type === 'host_live_beacon') return;

      if (type === 'student_join') {
        if (payload?.publicCode && (!this.config.isPublic || String(payload.publicCode).trim() !== this.publicCode)) return;
        const sName = String(payload?.displayName || '').trim().slice(0, 48);
        if (!sid || !sName) return MeshTransport.send(sid, 'error_msg', { message: 'User ID and Display Name are required.' });

        const blocked = Store.getBlocked();
        if (blocked[sid]) return MeshTransport.send(sid, 'error_msg', { message: 'You have been blocked by this teacher.' });
        if (!this.config.isPublic && this.config.allowedStudentIds && !this.config.allowedStudentIds.includes(sid) && !this.participants.has(sid)) {
          return MeshTransport.send(sid, 'error_msg', { message: 'This challenge is restricted to a selected group.' });
        }

        const existing = this.participants.get(sid);
        const isQuiz = this.config.challenge.challengeType === 'quiz';
        if (!isQuiz) {
          if (existing && existing.disconnected && this.status !== 'lobby') {
            return MeshTransport.send(sid, 'error_msg', { message: `You disconnected from "${this.config.challenge.name}" and cannot rejoin.` });
          }
          if (!existing && this.status !== 'lobby') {
            return MeshTransport.send(sid, 'error_msg', { message: 'This challenge is already in progress.' });
          }
        }

        if (!this.config.isPublic) {
          const roster = Store.getRoster();
          if (!roster[sid]) roster[sid] = { studentId: sid, name: sName, nameHistory: payload?.nameHistory || [], points: 0, quizMarks: 0, joinedAt: Date.now() };
          else roster[sid].name = sName;
          Store.saveRoster(roster);
        }

        if (!existing) {
          this.participants.set(sid, { id: sid, name: sName, points: 0, prevPoints: 0, streak: 0, disconnected: false, correctCount: 0, wrongQuestions: [], quizDraftAnswers: {}, quizSubmitted: false, joinedAt: Date.now() });
        } else {
          existing.disconnected = false;
          existing.name = sName;
        }
        this._syncAll();
      } else if (type === 'student_exit') {
        const p = this.participants.get(sid);
        if (!p) return;
        if (this.status === 'lobby') { this.participants.delete(sid); this._syncAll(); }
        else {
          if (this.config.challenge.challengeType === 'quiz' && p.quizSubmitted) return;
          p.disconnected = true;
          this.onUIEvent('error_msg', { message: `${p.name} left ${this.config.challenge.name}.` });
          this._syncAll(); this._checkAllAnswered();
        }
      } else if (type === 'student_answer') {
        if (this.status !== 'question' || this.config.challenge.challengeType === 'quiz') return;
        const p = this.participants.get(sid);
        if (!p || p.disconnected || this.currentAnswers.has(sid)) return;
        const q = this.config.challenge.questions[this.questionIndex];
        if (!q) return;

        const choice = payload?.choice, correctArr = Array.isArray(q.correct) ? q.correct : [q.correct];
        let isCorrect = false;
        if (q.isMultiple) {
          const picks = Array.isArray(choice) ? choice : (choice ? [choice] : []), sSet = new Set(picks), cSet = new Set(correctArr);
          isCorrect = sSet.size === cSet.size && [...sSet].every(x => cSet.has(x));
        } else isCorrect = correctArr.includes(Array.isArray(choice) ? choice[0] : choice);

        const elapsed = Math.max(0, (Date.now() - this.questionStartedAt) / 1000), duration = Math.max(1, Number(q.duration) || 20);
        const earned = isCorrect ? Math.round(Number(q.maxPoints || 1000) * (0.5 + 0.5 * Math.max(0, Math.min(1, 1 - (elapsed / duration))))) : 0;
        if (isCorrect) { p.points += earned; p.correctCount += 1; p.streak = (p.streak || 0) + 1; } else { p.streak = 0; }
        this.currentAnswers.set(sid, { choice, isCorrect, earned });
        this._saveSnapshot();

        MeshTransport.send(sid, 'student_state', this._buildStudentState(sid));
        this.onUIEvent('tick', { timeLeft: this.timeLeft, answeredCount: this.currentAnswers.size });
        this._checkAllAnswered();
      } else if (type === 'quiz_autosave') {
        const p = this.participants.get(sid);
        if (!p || p.quizSubmitted || this.status !== 'question') return;
        p.quizDraftAnswers = { ...(payload?.answers || {}) };
        this._saveSnapshot(); this._emitHostState();
      } else if (type === 'quiz_submit') {
        const p = this.participants.get(sid);
        if (!p || p.quizSubmitted || this.status !== 'question') return;
        p.quizDraftAnswers = { ...(payload?.answers || {}) }; p.quizSubmitted = true;
        this._saveSnapshot(); MeshTransport.send(sid, 'student_state', this._buildStudentState(sid)); this._emitHostState();
      } else if (type === 'quiz_paste_flag') {
        const p = this.participants.get(sid); if (!p) return;
        p.disconnected = true; this.onUIEvent('error_msg', { message: `Potential LLM (AI) use by ${p.name}` });
        MeshTransport.send(sid, 'disconnected_from_challenge', { challengeName: this.config.challenge.name, message: 'Disconnected: Pasting large text is not allowed during quizzes.' });
        this._syncAll();
      } else if (type === 'chat_message') {
        if (this.config.challenge.challengeType !== 'quiz' && (this.status === 'question' || this.status === 'double_anim')) return;
        const p = this.participants.get(sid); if (!p) return;
        const text = String(payload?.text || '').trim().slice(0, 350); if (!text) return;
        const chatPayload = { msgId: genId('cmsg'), senderName: p.name, text, isTeacher: false, studentId: sid, timestamp: Date.now() };
        MeshTransport.send(sid, 'chat_message', chatPayload); this.onUIEvent('chat_message', chatPayload);
      } else if (type === 'chat_ack') {
        this.onUIEvent('chat_ack', { msgId: payload?.msgId });
      }
    }

    sendHostChat(text, targetStudentId = null) {
      const clean = String(text || '').trim().slice(0, 350); if (!clean) return;
      const targetP = targetStudentId ? this.participants.get(targetStudentId) : null;
      const chatPayload = { msgId: genId('cmsg'), senderName: this.profile.displayName || 'Teacher', text: clean, isTeacher: true, targetStudentId: targetStudentId || null, targetName: targetP ? targetP.name : null, timestamp: Date.now() };
      this.onUIEvent('chat_message', chatPayload); this._broadcastStudents('chat_message', chatPayload, targetStudentId);
    }

    sendChatAck(msgId, targetStudentId) { if (targetStudentId) MeshTransport.send(targetStudentId, 'chat_ack', { msgId }); }
    startGame() { if (this.status !== 'lobby' || this.participants.size < 1) return; clearInterval(this.lobbyBeaconTimer); this._startQuestion(0); }
    skipTimer() { if (this.status === 'question' && this.config.challenge.challengeType !== 'quiz') this._showBreakdown(); }
    nextStep() {
      clearInterval(this.autoPilotTimer);
      this.autoPilotSecondsLeft = null;
      if (this.status === 'breakdown') { if (this.questionIndex >= this.config.challenge.questions.length - 1) this._finishSession(); else this._showLeaderboard(); }
      else if (this.status === 'leaderboard') { if (this.questionIndex + 1 < this.config.challenge.questions.length) this._startQuestion(this.questionIndex + 1); else this._finishSession(); }
    }
    finishQuizEarly() { if (this.config.challenge.challengeType === 'quiz') this._finishSession(); }

    cancelSession() {
      this._clearTimers();
      Store.clearLiveState();
      MeshTransport.updateLiveMeta(this.profile, {});
      MeshTransport.send('*', 'host_live_beacon', { isLive: false, sessionId: this.sessionId, teacherId: this.profile.userId });
      this._broadcastStudents('game_cancelled', { challengeId: this.config.challenge.id, challengeName: this.config.challenge.name });
      this.onUIEvent('game_cancelled', {});
      this.destroy();
    }

    _clearTimers() { clearInterval(this.questionTimer); clearInterval(this.lobbyBeaconTimer); clearTimeout(this.doubleAnimTimer); clearInterval(this.autoPilotTimer); }

    _sortedParticipants() {
      return Array.from(this.participants.values())
        .sort((a, b) => ((a.disconnected ? 1 : 0) - (b.disconnected ? 1 : 0)) || (b.points - a.points) || (b.correctCount - a.correctCount) || (a.joinedAt - b.joinedAt))
        .map((p, idx) => ({ ...p, rank: idx + 1 }));
    }

    _checkAllAnswered() {
      if (this.status !== 'question' || this.config.challenge.challengeType === 'quiz') return;
      const active = Array.from(this.participants.values()).filter(p => !p.disconnected);
      if (active.length > 0 && active.every(p => this.currentAnswers.has(p.id))) this._showBreakdown();
    }

    _resumeQuestionTimer() {
      this._clearTimers();
      this.autoPilotSecondsLeft = null;
      this._syncAll();
      const isQuiz = this.config.challenge.challengeType === 'quiz';
      this.questionTimer = setInterval(() => {
        this.timeLeft -= 1;
        this._saveSnapshot();
        const cnt = isQuiz ? Array.from(this.participants.values()).filter(p => p.quizSubmitted).length : this.currentAnswers.size;
        this.onUIEvent('tick', { timeLeft: this.timeLeft, answeredCount: cnt });
        this._broadcastStudents('tick', { timeLeft: this.timeLeft });
        if (this.timeLeft <= 0) { if (isQuiz) this._finishSession(); else this._showBreakdown(); }
      }, 1000);
    }

    _startQuestion(index) {
      this._clearTimers();
      this.autoPilotSecondsLeft = null;
      const ch = this.config.challenge;
      if (ch.challengeType === 'quiz') {
        this.status = 'question';
        this.timeLeft = Math.max(60, Math.min(5400, Number(ch.quizDuration) || 900));
        this.questionStartedAt = Date.now();
        this._resumeQuestionTimer();
        return;
      }
      this.questionIndex = index; this.currentAnswers = new Map(); this.lastBreakdown = null; this.lastLeaderboard = null;
      const q = ch.questions[index]; if (!q) return this._finishSession();
      this.participants.forEach(p => { p.prevPoints = p.points; });
      const beginTimer = () => { this.status = 'question'; this.timeLeft = q.duration || 20; this.questionStartedAt = Date.now(); this._resumeQuestionTimer(); };
      if (q.isDouble) { this.status = 'double_anim'; this.timeLeft = q.duration || 20; this._syncAll(); this.doubleAnimTimer = setTimeout(beginTimer, 2300); }
      else beginTimer();
    }

    _showBreakdown() {
      this._clearTimers();
      this.status = 'breakdown';
      const q = this.config.challenge.questions[this.questionIndex], counts = { A: 0, B: 0, C: 0, D: 0 };
      let correctCount = 0;
      const activeChoices = ['A', 'B', 'C', 'D'].filter(k => q.choices && q.choices[k] && q.choices[k].trim() !== '');
      this.participants.forEach(p => {
        const ans = this.currentAnswers.get(p.id);
        if (ans?.choice) (Array.isArray(ans.choice) ? ans.choice : [ans.choice]).forEach(c => { if (counts[c] !== undefined) counts[c]++; });
        if (ans?.isCorrect) correctCount++;
        if (!ans || !ans.isCorrect) {
          p.streak = 0;
          p.wrongQuestions.push({ questionNumber: this.questionIndex + 1, questionText: q.text, chosen: ans ? (Array.isArray(ans.choice) ? ans.choice.join(', ') : (ans.choice || 'No answer')) : 'No answer', correct: Array.isArray(q.correct) ? q.correct.join(', ') : q.correct });
        }
      });
      this.lastBreakdown = { counts, activeChoices, correct: q.correct, isQuiz: false, correctCount, totalParticipants: this.participants.size };
      this._scheduleAutoPilotIfNeeded();
      this._syncAll();
    }

    _showLeaderboard() {
      this._clearTimers();
      this.status = 'leaderboard';
      const sorted = this._sortedParticipants();
      this.lastLeaderboard = { top5: sorted.slice(0, 5).map(p => ({ id: p.id, name: p.name, prevPoints: p.prevPoints, points: p.points, streak: p.streak || 0, disconnected: Boolean(p.disconnected), rank: p.rank })), totalParticipants: sorted.length, isFinalQuestion: this.questionIndex >= this.config.challenge.questions.length - 1 };
      this._scheduleAutoPilotIfNeeded();
      this._syncAll();
    }

    _finishSession() {
      this._clearTimers();
      Store.clearLiveState();
      MeshTransport.updateLiveMeta(this.profile, {});
      MeshTransport.send('*', 'host_live_beacon', { isLive: false, sessionId: this.sessionId, teacherId: this.profile.userId });

      const ch = this.config.challenge, sorted = this._sortedParticipants(), finishedAt = Date.now(), isQuiz = ch.challengeType === 'quiz';
      const allResults = Store.getResults(), roster = Store.getRoster();

      if (isQuiz) {
        const totalMarks = ch.questions.reduce((a, q) => a + Math.max(1, Number(q.maxMarks) || 1), 0);
        const quizParticipants = sorted.map(p => {
          const saved = p.quizDraftAnswers || {};
          return { id: p.id, name: p.name, rank: p.rank, points: 0, totalMarks, corrected: false, disconnected: false, submitted: Boolean(p.quizSubmitted), correctCount: 0, totalQuestions: ch.questions.length, quizQuestions: ch.questions.map((q, idx) => ({ id: q.id, questionNumber: idx + 1, text: q.text, modelAnswer: q.modelAnswer || '', maxMarks: Math.max(1, Number(q.maxMarks) || 1), studentAnswer: String(saved[q.id] || '').trim(), isCorrect: null })), wrongQuestions: [] };
        });
        allResults[ch.id] = { challengeId: ch.id, teacherId: this.profile.userId, teacherName: this.profile.displayName || 'Teacher', challengeName: ch.name, challengeType: 'quiz', finishedAt, totalQuestions: ch.questions.length, totalMarks, participants: quizParticipants };
      } else {
        for (const p of sorted) { const pts = p.disconnected ? 0 : p.points; if (!p.disconnected && roster[p.id]) roster[p.id].points = (roster[p.id].points || 0) + pts; }
        allResults[ch.id] = { challengeId: ch.id, teacherId: this.profile.userId, teacherName: this.profile.displayName || 'Teacher', challengeName: ch.name, challengeType: 'mcq', finishedAt, totalQuestions: ch.questions.length, participants: sorted.map(p => ({ id: p.id, name: p.name, rank: p.rank, points: p.disconnected ? 0 : p.points, disconnected: Boolean(p.disconnected), correctCount: p.correctCount, totalQuestions: ch.questions.length, wrongQuestions: p.wrongQuestions })) };
      }

      Store.saveRoster(roster); Store.saveResults(allResults);
      const notifs = Store.getNotifications();
      notifs.unshift({ id: genId('ntf'), message: `"${ch.name}" finished (${sorted.length} participants).`, challengeId: ch.id, createdAt: Date.now(), read: false });
      Store.saveNotifications(notifs);

      this.participants.forEach(p => {
        const resEntry = (allResults[ch.id].participants || []).find(x => x.id === p.id);
        MeshTransport.send(p.id, 'game_finished', {
          challengeId: ch.id, challengeName: ch.name, challengeType: ch.challengeType || 'mcq', teacherId: this.profile.userId, teacherName: this.profile.displayName || 'Teacher',
          finishedAt, totalQuestions: ch.questions.length, totalParticipants: sorted.length,
          top5: sorted.slice(0, 5).map(x => ({ id: x.id, name: x.name, points: x.disconnected ? 0 : x.points, correctCount: x.correctCount, streak: x.streak || 0, disconnected: Boolean(x.disconnected), rank: x.rank })),
          participants: sorted.map(x => ({ id: x.id, name: x.name, points: x.disconnected ? 0 : x.points, correctCount: x.correctCount, streak: x.streak || 0, disconnected: Boolean(x.disconnected), rank: x.rank })),
          myResult: resEntry || null, soloSnapshot: ch
        });
      });

      this.status = 'finished';
      this.onUIEvent('game_finished', {
        challengeId: ch.id, challengeName: ch.name, challengeType: ch.challengeType || 'mcq', totalQuestions: ch.questions.length, totalParticipants: sorted.length,
        top5: sorted.slice(0, 5).map(x => ({ id: x.id, name: x.name, points: x.disconnected ? 0 : x.points, correctCount: x.correctCount, streak: x.streak || 0, disconnected: Boolean(x.disconnected), rank: x.rank })),
        participants: sorted.map(x => ({ id: x.id, name: x.name, points: x.disconnected ? 0 : x.points, correctCount: x.correctCount, streak: x.streak || 0, disconnected: Boolean(x.disconnected), rank: x.rank }))
      });
    }

    _buildHostState() {
      const ch = this.config.challenge, isQuiz = ch.challengeType === 'quiz', q = isQuiz ? null : (ch.questions[this.questionIndex] || null), sorted = this._sortedParticipants();
      return {
        active: true, sessionId: this.sessionId, challengeId: ch.id, challengeName: ch.name, challengeType: ch.challengeType || 'mcq', quizDuration: ch.quizDuration || 900,
        teacherName: this.profile.displayName || 'Teacher', isPublic: this.config.isPublic, publicCode: this.publicCode, joinUrl: this.joinUrl, groupName: this.config.groupName || null,
        status: this.status, questionIndex: this.questionIndex, totalQuestions: ch.questions.length,
        participants: sorted.map(p => ({ id: p.id, name: p.name, points: p.points, disconnected: Boolean(p.disconnected), verified: true, rank: p.rank, streak: p.streak || 0, submitted: Boolean(p.quizSubmitted), answeredCount: Object.keys(p.quizDraftAnswers || {}).filter(k => String(p.quizDraftAnswers[k] || '').trim() !== '').length })),
        question: q ? { id: q.id, text: q.text, choices: q.choices, isMultiple: Boolean(q.isMultiple), correct: (this.status === 'breakdown' || this.status === 'leaderboard') ? q.correct : undefined, maxPoints: q.maxPoints, duration: q.duration, isDouble: q.isDouble } : null,
        timeLeft: this.timeLeft, answeredCount: isQuiz ? sorted.filter(p => p.quizSubmitted).length : this.currentAnswers.size, breakdown: this.lastBreakdown, leaderboard: this.lastLeaderboard
      };
    }

    _buildStudentState(studentId) {
      const ch = this.config.challenge, isQuiz = ch.challengeType === 'quiz', q = isQuiz ? null : (ch.questions[this.questionIndex] || null);
      const p = this.participants.get(studentId), sorted = this._sortedParticipants(), meRanked = p ? sorted.find(x => x.id === studentId) : null, myAnswer = (!isQuiz && studentId) ? this.currentAnswers.get(studentId) : null;
      return {
        active: true, sessionId: this.sessionId, challengeId: ch.id, challengeName: ch.name, challengeType: ch.challengeType || 'mcq', quizDuration: ch.quizDuration || 900,
        teacherName: this.profile.displayName || 'Teacher', status: this.status, joined: Boolean(p && !p.disconnected), canChat: true, participantCount: this.participants.size,
        questionIndex: this.questionIndex, totalQuestions: ch.questions.length,
        questions: isQuiz ? ch.questions.map(qq => ({ id: qq.id, text: qq.text, maxMarks: qq.maxMarks || 1 })) : undefined,
        savedQuizAnswers: isQuiz && p ? (p.quizDraftAnswers || {}) : undefined, quizSubmitted: isQuiz && p ? Boolean(p.quizSubmitted) : false,
        question: q ? { id: q.id, text: q.text, choices: q.choices, isMultiple: Boolean(q.isMultiple), maxPoints: q.maxPoints, duration: q.duration, isDouble: q.isDouble } : null,
        timeLeft: this.timeLeft, myAnswer: myAnswer ? myAnswer.choice : null, myRoundResult: this.status === 'breakdown' ? (myAnswer || { choice: null, isCorrect: false, earned: 0 }) : null,
        correctChoice: this.status === 'breakdown' && q ? (Array.isArray(q.correct) ? q.correct.join(', ') : q.correct) : null,
        breakdown: this.lastBreakdown, leaderboard: this.lastLeaderboard,
        hostAway: this.autoPilot, autoPilotSecondsLeft: this.autoPilot ? this.autoPilotSecondsLeft : null,
        me: meRanked ? { id: meRanked.id, name: meRanked.name, points: meRanked.points, correctCount: meRanked.correctCount, streak: meRanked.streak || 0, disconnected: false, rank: meRanked.rank } : null
      };
    }

    _emitHostState() { this.onUIEvent('host_state', this._buildHostState()); }
    _broadcastStudents(type, payload, targetStudentId = null) { this.participants.forEach(p => { if (!targetStudentId || p.id === targetStudentId) MeshTransport.send(p.id, type, payload); }); }
    _syncAll() { this._updateLiveMetaStatus(); this._emitHostState(); this.participants.forEach(p => { MeshTransport.send(p.id, 'student_state', this._buildStudentState(p.id)); }); }
    destroy() { this.destroyed = true; this._clearTimers(); if (this.unsubMesh) this.unsubMesh(); if (this.publicCode) MeshTransport.leaveBrowserRoom(`room_${this.publicCode}`); }
  }

  // ---------------- STUDENT MESH CLIENT ----------------
  class StudentClient {
    constructor(onEvent) {
      this.onEvent = onEvent;
      this.activeHostId = null;
      this.unsub = null;
      this.pendingSyncs = new Map();
      this.internetLiveByTeacher = new Map();
      this.pendingJoinTimer = null;
      this.pendingJoinFn = null;
      this.pendingJoinRoom = null;
    }

    async init() {
      const profile = getProfile();
      MeshTransport.init(profile, {});
      this.unsub = MeshTransport.onEvent((ev, data) => {
        if (ev === 'peers') {
          this._emitCombinedLiveList(data);
        } else if (ev === 'internet_peer_join') {
          for (const [tid, req] of this.pendingSyncs.entries()) {
            if (`u_${tid}` === data.roomKey) MeshTransport.send(tid, req.msgType, getProfile(), data.roomKey);
          }
          if (this.pendingJoinFn && this.pendingJoinRoom === data.roomKey) this.pendingJoinFn();
        } else if (ev === 'packet') {
          this._onPacket(data);
        }
      });
      this._emitCombinedLiveList(MeshTransport.getNearbyPeers());
      this.syncAllTeachers();
    }

    _emitCombinedLiveList(localPeers) {
      const teachers = Store.getStudentTeachers();
      const teacherSet = new Set(teachers.map(t => t.teacherId));
      const myId = getProfile().userId;
      const now = Date.now();
      const byTeacher = new Map();

      for (const p of (localPeers || [])) {
        if (!p.liveMeta) continue;
        try {
          const meta = JSON.parse(p.liveMeta);
          if (!meta || !meta.isLive) continue;
          if (!meta.isPublic && !teacherSet.has(p.userId)) continue;
          if (meta.allowedStudentIds && !meta.allowedStudentIds.includes(myId)) continue;
          byTeacher.set(meta.teacherId || p.userId, meta);
        } catch {}
      }

      this.internetLiveByTeacher.forEach((meta, tid) => {
        if (!meta || !meta.isLive || (meta.beaconAt && (now - meta.beaconAt) > 15000)) {
          this.internetLiveByTeacher.delete(tid);
          return;
        }
        if (!meta.isPublic && !teacherSet.has(tid)) return;
        if (meta.allowedStudentIds && !meta.allowedStudentIds.includes(myId)) return;
        byTeacher.set(tid, meta);
      });

      this.onEvent('student_live_list', Array.from(byTeacher.values()));
    }

    async connectToTeacher(teacherId, msgType = 'student_sync') {
      const profile = getProfile();
      const roomKey = `u_${teacherId}`;
      await MeshTransport.joinBrowserRoom(roomKey);

      return new Promise((resolve, reject) => {
        const sendNow = () => MeshTransport.send(teacherId, msgType, profile, roomKey);
        const retryInt = setInterval(sendNow, 1500);
        const timer = setTimeout(() => {
          clearInterval(retryInt);
          this.pendingSyncs.delete(teacherId);
          reject(new Error('Teacher is currently offline (LAN & Internet).'));
        }, 12000);
        this.pendingSyncs.set(teacherId, { resolve, reject, timer, retryInt, msgType });
        sendNow();
      });
    }

    syncAllTeachers() {
      Store.getStudentTeachers().forEach(t => { this.connectToTeacher(t.teacherId, 'student_sync').catch(() => {}); });
    }

    leaveTeacher(teacherId) {
      MeshTransport.send(teacherId, 'student_leave_teacher', { userId: getProfile().userId }, `u_${teacherId}`);
      MeshTransport.leaveBrowserRoom(`u_${teacherId}`);
      this.internetLiveByTeacher.delete(teacherId);
      Store.saveStudentTeachers(Store.getStudentTeachers().filter(t => t.teacherId !== teacherId));
      Store.saveStudentHistory(Store.getStudentHistory().filter(h => h.teacherId !== teacherId));
      this._emitCombinedLiveList(MeshTransport.getNearbyPeers());
    }

    _clearPendingJoin() {
      if (this.pendingJoinTimer) { clearInterval(this.pendingJoinTimer); this.pendingJoinTimer = null; }
      this.pendingJoinFn = null; this.pendingJoinRoom = null;
    }

    async joinByCode(code6) {
      this._clearPendingJoin();
      const code = String(code6 || '').trim(), profile = getProfile(), roomKey = `room_${code}`;
      if (window.showToast) window.showToast('Connecting to P2P room...');
      await MeshTransport.joinBrowserRoom(roomKey);

      const peers = MeshTransport.getNearbyPeers();
      let hostId = null;
      for (const p of peers) {
        try { const m = JSON.parse(p.liveMeta || '{}'); if (m.isLive && m.isPublic && m.publicCode === code) { hostId = p.userId; break; } } catch {}
      }

      const sendJoin = () => {
        if (hostId) { this.activeHostId = hostId; MeshTransport.send(hostId, 'student_join', { ...profile, publicCode: code }); }
        else { this.activeHostId = null; MeshTransport.send('*', 'student_join', { ...profile, publicCode: code }, roomKey); }
      };
      this.pendingJoinRoom = roomKey; this.pendingJoinFn = sendJoin; sendJoin();
      let attempts = 0;
      this.pendingJoinTimer = setInterval(() => {
        attempts++;
        if (attempts > 10) { this._clearPendingJoin(); this.onEvent('error_msg', { message: 'Could not reach host with that 6-digit code.' }); return; }
        sendJoin();
      }, 1500);
    }

    async joinTeacherSession(teacherId) {
      this._clearPendingJoin();
      const profile = getProfile(), roomKey = `u_${teacherId}`;
      this.activeHostId = teacherId;
      await MeshTransport.joinBrowserRoom(roomKey);
      const sendJoin = () => MeshTransport.send(teacherId, 'student_join', profile, roomKey);
      this.pendingJoinRoom = roomKey; this.pendingJoinFn = sendJoin; sendJoin();
      let attempts = 0;
      this.pendingJoinTimer = setInterval(() => { attempts++; if (attempts > 8) { this._clearPendingJoin(); return; } sendJoin(); }, 1500);
    }

    send(type, payload) {
      const profile = getProfile();
      MeshTransport.send(this.activeHostId || '*', type, { ...(payload || {}), userId: profile.userId });
    }

    _onPacket(pkt) {
      const { from, type, payload } = pkt;

      if (type === 'host_live_beacon' && payload) {
        const tid = payload.teacherId || from;
        if (!payload.isLive) this.internetLiveByTeacher.delete(tid);
        else this.internetLiveByTeacher.set(tid, { ...payload, teacherId: tid, beaconAt: Date.now() });
        this._emitCombinedLiveList(MeshTransport.getNearbyPeers());
        return;
      }

      if (type === 'teacher_sync_data' && payload) {
        const pending = this.pendingSyncs.get(payload.teacherId);
        if (pending) { clearTimeout(pending.timer); clearInterval(pending.retryInt); this.pendingSyncs.delete(payload.teacherId); pending.resolve(payload); }
        this._applyTeacherSync(payload);
        return;
      }

      if (type === 'teacher_blocked' && payload) {
        const pending = this.pendingSyncs.get(payload.teacherId);
        if (pending) { clearTimeout(pending.timer); clearInterval(pending.retryInt); this.pendingSyncs.delete(payload.teacherId); pending.reject(new Error('You have been blocked by this teacher.')); }
        this._clearPendingJoin();
        this.onEvent('error_msg', { message: 'You have been blocked by this teacher.' });
        return;
      }

      if (type === 'student_state' && from) { this._clearPendingJoin(); this.activeHostId = from; }
      if (type === 'error_msg') { this._clearPendingJoin(); }
      if (type === 'game_cancelled' || type === 'game_finished') {
        this._clearPendingJoin();
        if (from) this.internetLiveByTeacher.delete(from);
        this._emitCombinedLiveList(MeshTransport.getNearbyPeers());
      }

      if (type === 'game_finished' && payload) {
        if (payload.soloSnapshot) { const cache = Store.getSoloCache(); cache[payload.challengeId] = payload.soloSnapshot; Store.saveSoloCache(cache); }
        if (payload.myResult) {
          const hist = Store.getStudentHistory();
          hist.unshift({
            id: genId('hst'), challengeId: payload.challengeId, challengeName: payload.challengeName, challengeType: payload.challengeType,
            teacherId: payload.teacherId, teacherName: payload.teacherName, finishedAt: payload.finishedAt,
            rank: payload.myResult.rank, totalParticipants: payload.totalParticipants, points: payload.myResult.points || 0,
            totalMarks: payload.myResult.totalMarks, corrected: Boolean(payload.myResult.corrected), disconnected: Boolean(payload.myResult.disconnected),
            correctCount: payload.myResult.correctCount || 0, totalQuestions: payload.totalQuestions,
            wrongQuestions: payload.myResult.wrongQuestions || [], quizQuestions: payload.myResult.quizQuestions || [], sessionMode: 'live'
          });
          Store.saveStudentHistory(hist);
        }
      }

      this.onEvent(type, payload);
    }

    _applyTeacherSync(data) {
      const teachers = Store.getStudentTeachers();
      const idx = teachers.findIndex(t => t.teacherId === data.teacherId);
      const entry = { teacherId: data.teacherId, teacherName: data.teacherName, points: data.points || 0, quizMarks: data.quizMarks || 0 };
      if (idx === -1) teachers.push(entry); else teachers[idx] = entry;
      Store.saveStudentTeachers(teachers);

      if (data.live && data.live.isLive) this.internetLiveByTeacher.set(data.teacherId, { ...data.live, teacherId: data.teacherId, beaconAt: Date.now() });
      else this.internetLiveByTeacher.delete(data.teacherId);
      this._emitCombinedLiveList(MeshTransport.getNearbyPeers());

      if (Array.isArray(data.quizzes) && data.quizzes.length > 0) {
        const hist = Store.getStudentHistory();
        for (const qz of data.quizzes) {
          const hIdx = hist.findIndex(h => h.challengeId === qz.challengeId && h.challengeType === 'quiz' && h.sessionMode !== 'solo');
          if (hIdx !== -1) hist[hIdx] = { ...hist[hIdx], ...qz, sessionMode: 'live' };
          else hist.unshift({ id: genId('hst'), ...qz, sessionMode: 'live' });
        }
        Store.saveStudentHistory(hist);
      }
      this.onEvent('teacher_synced', data);
    }
  }

  window.ChallengeP2P = {
    genId, getProfile, saveProfile, updateDisplayName, setRole, importUserId,
    Store, MeshTransport, HostEngine, StudentClient, startTeacherDaemon, pushTeacherSyncToStudent
  };
})();