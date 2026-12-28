"use strict";

// ============================================================================
// MonoLite HD - Main Window Guard
// Restores the native Windows title bar + resizable frame + small minimum size.
//
// Why this is needed: foo_ui_wizard (installed for Georgia-ReBORN) PERSISTS
// "FrameStyle = No Border", "Disable sizing" and a large "Minimum size" in
// foo_ui_wizard.dll.cfg and re-applies them AFTER the layout/panels have been
// created at startup. A one-shot call from the script is therefore overwritten.
// WindowGuard applies the settings, verifies them by reading them back, and
// re-applies on a timer / first resize events until they stick. All failures
// are logged (no silent catch) and can be inspected via the settings menu.
// ============================================================================

const WindowGuard = {
    backend: "none",      // "UIWizard" | "fb.Window" | "none"
    uiw: null,
    log: [],
    attempts: 0,
    checks: 0,
    lastCheckTick: 0,
    frameOk: false,
    started: false,
    _timers: [],

    MIN_DP_W: 260,        // minimum window width  in 96-dpi units (520 px @ 200%, ~13% of a 4K screen)
    MIN_DP_H: 240,        // minimum window height in 96-dpi units

    _log(msg) {
        const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
        this.log.push(line);
        if (this.log.length > 80) this.log.shift();
        try { console.log("MonoLite HD / WindowGuard: " + msg); } catch (e) {}
    },

    _set(obj, prop, val) {
        try {
            obj[prop] = val;
            return true;
        } catch (e) {
            this._log(`set ${prop}=${val} FAILED: ${e && e.message ? e.message : e}`);
            return false;
        }
    },

    _get(obj, prop) {
        try {
            return obj[prop];
        } catch (e) {
            return undefined;
        }
    },

    minW() { return Math.max(300, S(this.MIN_DP_W)); },
    minH() { return Math.max(240, S(this.MIN_DP_H)); },

    connect() {
        if (this.uiw) return true;
        try {
            // Do NOT gate on utils.CheckComponent(): just try to create the COM object.
            this.uiw = new ActiveXObject("UIWizard");
            this.backend = "UIWizard";
            this._log("UIWizard COM object connected");
            return true;
        } catch (e) {
            this.uiw = null;
            this._log("UIWizard COM unavailable: " + (e && e.message ? e.message : e));
        }
        try {
            if (typeof fb !== "undefined" && fb.Window) {
                this.backend = "fb.Window";
                this._log("Using JSplitter fb.Window API");
                return true;
            }
        } catch (e) {}
        this.backend = "none";
        return false;
    },

    // Read back the effective state
    state() {
        const st = { backend: this.backend };
        if (this.uiw) {
            st.FrameStyle = this._get(this.uiw, "FrameStyle");
            st.DisableWindowSizing = this._get(this.uiw, "DisableWindowSizing");
            st.DisableWindowMaximizing = this._get(this.uiw, "DisableWindowMaximizing");
            st.WindowMinSize = this._get(this.uiw, "WindowMinSize");
            st.WindowMinWidth = this._get(this.uiw, "WindowMinWidth");
            st.WindowMinHeight = this._get(this.uiw, "WindowMinHeight");
            st.WindowMaxSize = this._get(this.uiw, "WindowMaxSize");
            st.MoveStyle = this._get(this.uiw, "MoveStyle");
            st.WindowWidth = this._get(this.uiw, "WindowWidth");
            st.WindowHeight = this._get(this.uiw, "WindowHeight");
        } else if (this.backend === "fb.Window") {
            const w = fb.Window;
            st.FrameStyle = this._get(w, "FrameStyle");
            st.WindowMinSize = this._get(w, "MinSize");
            st.WindowMinWidth = this._get(w, "MinWidth");
            st.WindowMinHeight = this._get(w, "MinHeight");
            st.WindowMaxSize = this._get(w, "MaxSize");
            st.WindowWidth = this._get(w, "Width");
            st.WindowHeight = this._get(w, "Height");
        }
        return st;
    },

    isGood(st) {
        if (!st || this.backend === "none") return false;
        if (st.FrameStyle !== 0) return false;
        if (st.DisableWindowSizing === true) return false;
        if (st.DisableWindowMaximizing === true) return false;
        if (st.WindowMinSize === true && typeof st.WindowMinWidth === "number" && st.WindowMinWidth > this.minW() + 4) return false;
        return true;
    },

    apply() {
        this.attempts++;
        if (!this.connect()) {
            this.frameOk = false;
            return false;
        }
        const mw = this.minW();
        const mh = this.minH();

        if (this.uiw) {
            const u = this.uiw;
            // Same order as Georgia-ReBORN uses with this component.
            this._set(u, "FrameStyle", 0);                 // Default native frame: title bar + borders
            this._set(u, "DisableWindowSizing", false);
            this._set(u, "DisableWindowMaximizing", false);
            this._set(u, "WindowMinSize", true);
            this._set(u, "WindowMaxSize", false);
            try {
                u.SetWindowSizeLimits(mw, mh, 9999, 9999);
            } catch (e) {
                this._log("SetWindowSizeLimits FAILED: " + (e && e.message ? e.message : e));
            }
            this._set(u, "WindowMinSize", true);
            this._set(u, "WindowMaxSize", false);
            this._set(u, "MoveStyle", 0);
            try { u.SetCaptionAreaSize(0, 0, 0, 0); } catch (e) {}
        } else if (this.backend === "fb.Window") {
            const w = fb.Window;
            this._set(w, "FrameStyle", 0);
            this._set(w, "MinWidth", mw);
            this._set(w, "MinHeight", mh);
            this._set(w, "MinSize", true);
            this._set(w, "MaxSize", false);
        }

        const st = this.state();
        this.frameOk = this.isGood(st);
        this._log(`apply #${this.attempts}: backend=${this.backend} FrameStyle=${st.FrameStyle} sizingDisabled=${st.DisableWindowSizing} minW=${st.WindowMinWidth} -> ${this.frameOk ? "OK" : "NOT APPLIED YET"}`);
        return this.frameOk;
    },

    // Re-apply only if something overwrote our settings
    verifyAndFix() {
        if (this.backend === "none" && !this.connect()) return;
        const st = this.state();
        if (!this.isGood(st)) {
            this.apply();
        } else {
            this.frameOk = true;
        }
    },

    start() {
        if (this.started) return;
        this.started = true;
        this.apply();
        // UI Wizard re-applies its persisted (borderless) settings after startup -> keep fixing a few times.
        const delays = [200, 600, 1500, 3000, 6000, 12000];
        for (let i = 0; i < delays.length; i++) {
            const tid = setTimeout(() => {
                try { this.verifyAndFix(); } catch (e) { this._log("verify error: " + e.message); }
                try { Shell.onWindowGuardUpdated(); } catch (e) {}
            }, delays[i]);
            this._timers.push(tid);
        }
    },

    stop() {
        for (let i = 0; i < this._timers.length; i++) {
            try { clearTimeout(this._timers[i]); } catch (e) {}
        }
        this._timers = [];
    },

    // Called from on_size: cheap, throttled verification while the window is settling
    onSize() {
        if (!this.started) return;
        const now = Date.now();
        if (this.checks >= 60 || now - this.lastCheckTick < 400) return;
        this.lastCheckTick = now;
        this.checks++;
        try { this.verifyAndFix(); } catch (e) {}
    },

    forceRestore() {
        this.checks = 0;
        const ok = this.apply();
        // second pass shortly afterwards in case UI Wizard re-applied in between
        const tid = setTimeout(() => { try { this.verifyAndFix(); } catch (e) {} }, 300);
        this._timers.push(tid);
        return ok;
    },

    // Fallback window dragging when the native title bar could not be restored
    beginMove() {
        if (this.frameOk) return false;
        try {
            if (typeof fb !== "undefined" && fb.Window && typeof fb.Window.MoveStart === "function") {
                fb.Window.MoveStart();
                return true;
            }
        } catch (e) {
            this._log("MoveStart failed: " + e.message);
        }
        return false;
    },

    describe() {
        const st = this.state();
        const lines = [];
        lines.push("MonoLite HD - 窗口诊断 (Window Diagnostics)");
        lines.push("");
        lines.push(`控制后端 Backend        : ${this.backend}`);
        lines.push(`状态 Status             : ${this.frameOk ? "已恢复原生标题栏/可缩放 (OK)" : "尚未生效 (NOT APPLIED)"}`);
        lines.push(`FrameStyle (0=原生)     : ${st.FrameStyle}`);
        lines.push(`DisableWindowSizing     : ${st.DisableWindowSizing}`);
        lines.push(`DisableWindowMaximizing : ${st.DisableWindowMaximizing}`);
        lines.push(`WindowMinSize           : ${st.WindowMinSize}  (${st.WindowMinWidth} x ${st.WindowMinHeight})`);
        lines.push(`目标最小尺寸            : ${this.minW()} x ${this.minH()} px`);
        lines.push(`窗口当前尺寸            : ${st.WindowWidth} x ${st.WindowHeight}`);
        lines.push(`应用次数 / 校验次数     : ${this.attempts} / ${this.checks}`);
        if (!this.frameOk) {
            lines.push("");
            lines.push("若上面显示未生效，请手动设置 UI Wizard 组件:");
            lines.push("  File -> Preferences -> 在左侧树中找到 \"UI Wizard\" 页");
            lines.push("  Frame style 选 Default ；取消勾选 Minimum size / Maximum size；Move style 选 Default");
            lines.push("  (这些是 Georgia-ReBORN 遗留并被 UI Wizard 持久保存的设置)");
        }
        lines.push("");
        lines.push("--- 日志 ---");
        for (let i = 0; i < this.log.length; i++) lines.push(this.log[i]);
        return lines.join("\r\n");
    }
};
