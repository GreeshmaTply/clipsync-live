/* ClipSync-Live — Frontend Controller & YouTube IFrame Integration */

(() => {
  "use strict";

  const state = {
    videoId: null,
    language: "English",
    notesMarkdown: "",
    chatHistory: [],
    isStreaming: false,
    abortController: null,
    ytApiReady: false,
    ytPlayer: null,
    ytPlayerReady: false,
    pendingVideoId: null,
    pendingSeekSeconds: null,
    quizQuestions: [],
    quizAnsweredCount: 0,
    quizCorrectCount: 0,
  };

  // DOM Elements
  const analyzeForm = document.getElementById("analyze-form");
  const urlInput = document.getElementById("url-input");
  const languageSelect = document.getElementById("language-select");
  const analyzeBtn = document.getElementById("analyze-btn");

  const playerPlaceholder = document.getElementById("player-placeholder");
  const statusDot = document.getElementById("status-dot");
  const statusText = document.getElementById("status-text");
  const metaLang = document.getElementById("meta-lang");

  const tabButtons = document.querySelectorAll(".tab-btn");
  const tabPanes = document.querySelectorAll(".tab-pane");
  const downloadMdBtn = document.getElementById("download-md-btn");

  const notesScroll = document.getElementById("notes-scroll");
  const notesEmpty = document.getElementById("notes-empty");
  const notesOutput = document.getElementById("notes-output");

  const chatMessages = document.getElementById("chat-messages");
  const chatEmpty = document.getElementById("chat-empty");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const chatSendBtn = document.getElementById("chat-send-btn");

  const generateQuizBtn = document.getElementById("generate-quiz-btn");
  const quizScore = document.getElementById("quiz-score");
  const quizEmpty = document.getElementById("quiz-empty");
  const quizContainer = document.getElementById("quiz-container");

  // ---------- YouTube IFrame API Setup ----------

  window.onYouTubeIframeAPIReady = () => {
    state.ytApiReady = true;
    if (state.pendingVideoId) {
      const vid = state.pendingVideoId;
      state.pendingVideoId = null;
      mountOrLoadPlayer(vid);
    }
  };

  function loadYouTubeIframeAPI() {
    if (window.YT && typeof window.YT.Player === "function") {
      state.ytApiReady = true;
      return;
    }
    if (document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      return;
    }
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.async = true;
    document.head.appendChild(tag);
  }

  function mountOrLoadPlayer(videoId) {
    if (!videoId) return;
    playerPlaceholder.classList.add("hidden");

    if (!state.ytApiReady || !window.YT || typeof window.YT.Player !== "function") {
      state.pendingVideoId = videoId;
      return;
    }

    if (state.ytPlayer) {
      if (state.ytPlayerReady && typeof state.ytPlayer.loadVideoById === "function") {
        state.ytPlayer.loadVideoById(videoId);
      } else {
        state.pendingVideoId = videoId;
      }
      return;
    }

    state.ytPlayerReady = false;
    state.ytPlayer = new window.YT.Player("player", {
      videoId,
      playerVars: {
        rel: 0,
        modestbranding: 1,
        enablejsapi: 1,
      },
      events: {
        onReady: () => {
          state.ytPlayerReady = true;
          if (state.pendingVideoId && state.pendingVideoId !== videoId) {
            const nextId = state.pendingVideoId;
            state.pendingVideoId = null;
            state.ytPlayer.loadVideoById(nextId);
          } else {
            state.pendingVideoId = null;
          }
          if (state.pendingSeekSeconds !== null) {
            const secs = state.pendingSeekSeconds;
            state.pendingSeekSeconds = null;
            state.ytPlayer.seekTo(secs, true);
            state.ytPlayer.playVideo();
          }
        },
      },
    });
  }

  function seekToTimestamp(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    if (state.ytPlayer && state.ytPlayerReady && typeof state.ytPlayer.seekTo === "function") {
      state.ytPlayer.seekTo(seconds, true);
      if (typeof state.ytPlayer.playVideo === "function") {
        state.ytPlayer.playVideo();
      }
    } else {
      state.pendingSeekSeconds = seconds;
      if (state.videoId) {
        mountOrLoadPlayer(state.videoId);
      }
    }
  }

  // ---------- Helpers ----------

  function extractVideoId(rawUrl) {
    const trimmed = (rawUrl || "").trim();
    if (!trimmed) return null;

    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
      return trimmed;
    }

    let normalized = trimmed;
    if (!/^[a-zA-Z]+:\/\//.test(normalized)) {
      normalized = `https://${normalized}`;
    }

    try {
      const parsed = new URL(normalized);
      let host = parsed.hostname.toLowerCase();
      if (host.startsWith("www.")) host = host.slice(4);

      const parts = parsed.pathname.split("/").filter(Boolean);
      let candidate = null;

      if (host === "youtu.be" && parts.length > 0) {
        candidate = parts[0];
      } else if (
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "music.youtube.com" ||
        host === "youtube-nocookie.com"
      ) {
        if (parsed.pathname === "/watch" || parts[0] === "watch") {
          candidate = parsed.searchParams.get("v");
        } else if (parts.length >= 2 && ["shorts", "embed", "live", "v"].includes(parts[0])) {
          candidate = parts[1];
        }
      }

      if (candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)) {
        return candidate;
      }
    } catch {
      return null;
    }
    return null;
  }

  function setStatus(message, mode = "idle") {
    statusText.textContent = message;
    statusDot.classList.remove("loading", "error");
    if (mode === "loading") statusDot.classList.add("loading");
    if (mode === "error") statusDot.classList.add("error");
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function injectTimestampPills(html) {
    return html.replace(/\[(\d{1,3}):(\d{2})\]/g, (_, mins, secs) => {
      const m = parseInt(mins, 10);
      const s = parseInt(secs, 10);
      if (s >= 60) return `[${mins}:${secs}]`;
      const totalSeconds = m * 60 + s;
      const label = `[${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}]`;
      return `<button type="button" class="timestamp-badge" data-seconds="${totalSeconds}" title="Jump to ${label}">${label}</button>`;
    });
  }

  function formatInlineMarkdown(rawText) {
    const codeTokens = [];
    let text = rawText.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeTokens.length;
      codeTokens.push(`<code>${escapeHtml(code)}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    text = escapeHtml(text);
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    text = injectTimestampPills(text);

    text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeTokens[Number(idx)]);
    return text;
  }

  function renderMarkdown(markdown) {
    const lines = (markdown || "").replace(/\r\n/g, "\n").split("\n");
    const htmlParts = [];
    let inCodeBlock = false;
    let codeLang = "";
    let codeLines = [];
    let listType = null;

    const closeList = () => {
      if (listType) {
        htmlParts.push(`</${listType}>`);
        listType = null;
      }
    };

    for (const line of lines) {
      const fenceMatch = line.match(/^```(\w*)\s*$/);
      if (fenceMatch) {
        closeList();
        if (!inCodeBlock) {
          inCodeBlock = true;
          codeLang = fenceMatch[1] || "";
          codeLines = [];
        } else {
          const langAttr = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : "";
          htmlParts.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
          inCodeBlock = false;
          codeLang = "";
          codeLines = [];
        }
        continue;
      }

      if (inCodeBlock) {
        codeLines.push(line);
        continue;
      }

      const trimmed = line.trim();
      if (!trimmed) {
        closeList();
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        closeList();
        const level = headingMatch[1].length;
        htmlParts.push(`<h${level}>${formatInlineMarkdown(headingMatch[2])}</h${level}>`);
        continue;
      }

      if (/^\[\d{1,3}:\d{2}\]\s+.+$/.test(trimmed) && !trimmed.startsWith("-")) {
        closeList();
        htmlParts.push(`<h3>${formatInlineMarkdown(trimmed)}</h3>`);
        continue;
      }

      const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
      if (ulMatch) {
        if (listType !== "ul") {
          closeList();
          listType = "ul";
          htmlParts.push("<ul>");
        }
        htmlParts.push(`<li>${formatInlineMarkdown(ulMatch[1])}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (olMatch) {
        if (listType !== "ol") {
          closeList();
          listType = "ol";
          htmlParts.push("<ol>");
        }
        htmlParts.push(`<li>${formatInlineMarkdown(olMatch[1])}</li>`);
        continue;
      }

      const quoteMatch = trimmed.match(/^>\s?(.*)$/);
      if (quoteMatch) {
        closeList();
        htmlParts.push(`<blockquote>${formatInlineMarkdown(quoteMatch[1])}</blockquote>`);
        continue;
      }

      closeList();
      htmlParts.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
    }

    if (inCodeBlock && codeLines.length > 0) {
      const langAttr = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : "";
      htmlParts.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
    }
    closeList();
    return htmlParts.join("\n");
  }

  function setInteractiveFeaturesEnabled(enabled) {
    chatInput.disabled = !enabled;
    chatSendBtn.disabled = !enabled;
    generateQuizBtn.disabled = !enabled;
  }

  function resetWorkspaceForNewVideo(videoId, language) {
    state.videoId = videoId;
    state.language = language;
    state.notesMarkdown = "";
    state.chatHistory = [];
    state.quizQuestions = [];
    state.quizAnsweredCount = 0;
    state.quizCorrectCount = 0;

    metaLang.textContent = language;

    notesOutput.innerHTML = "";
    notesOutput.classList.add("hidden");
    notesEmpty.classList.remove("hidden");
    downloadMdBtn.disabled = true;

    chatMessages.innerHTML = "";
    chatMessages.appendChild(chatEmpty);
    chatEmpty.classList.remove("hidden");

    quizContainer.innerHTML = "";
    quizContainer.classList.add("hidden");
    quizEmpty.classList.remove("hidden");
    quizScore.textContent = "5-Question Revision Check";

    setInteractiveFeaturesEnabled(false);
  }

  // ---------- Tabs ----------

  function switchTab(targetName) {
    tabButtons.forEach((btn) => {
      const isMatch = btn.dataset.tab === targetName;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });
    tabPanes.forEach((pane) => {
      const isMatch = pane.id === `tab-${targetName}`;
      pane.classList.toggle("active", isMatch);
      pane.hidden = !isMatch;
    });
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Global delegated click handler for all [MM:SS] coral timestamp pills
  document.addEventListener("click", (event) => {
    const badge = event.target.closest(".timestamp-badge[data-seconds]");
    if (!badge) return;
    const seconds = Number(badge.dataset.seconds);
    seekToTimestamp(seconds);
  });

  languageSelect.addEventListener("change", () => {
    state.language = languageSelect.value;
    metaLang.textContent = state.language;
  });

  // ---------- Analyze & SSE Streaming ----------

  async function handleAnalyzeSubmit(event) {
    event.preventDefault();
    const rawUrl = urlInput.value.trim();
    const selectedLanguage = languageSelect.value;
    const videoId = extractVideoId(rawUrl);

    if (!videoId) {
      setStatus("Invalid YouTube URL. Use watch?v=, youtu.be/, or /shorts/.", "error");
      urlInput.focus();
      return;
    }

    if (state.abortController) {
      state.abortController.abort();
    }
    const controller = new AbortController();
    state.abortController = controller;
    state.isStreaming = true;
    analyzeBtn.disabled = true;
    analyzeBtn.querySelector(".btn-label").textContent = "Analyzing...";

    resetWorkspaceForNewVideo(videoId, selectedLanguage);
    switchTab("notes");
    mountOrLoadPlayer(videoId);
    setStatus("Fetching captions & connecting to Gemini...", "loading");

    try {
      const response = await fetch("/api/analyze-stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: rawUrl, language: selectedLanguage }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorMessage = `Request failed (${response.status})`;
        try {
          const errJson = await response.json();
          if (errJson && errJson.detail) errorMessage = errJson.detail;
        } catch {
          // fallback to status message
        }
        throw new Error(errorMessage);
      }

      if (!response.body) {
        throw new Error("Streaming is not supported in this browser response.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let sseBuffer = "";
      let streamCompleted = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let boundary = sseBuffer.indexOf("\n\n");

        while (boundary !== -1) {
          const rawEvent = sseBuffer.slice(0, boundary);
          sseBuffer = sseBuffer.slice(boundary + 2);
          boundary = sseBuffer.indexOf("\n\n");

          const dataLines = rawEvent
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trimStart());

          if (dataLines.length === 0) continue;

          let payload;
          try {
            payload = JSON.parse(dataLines.join("\n"));
          } catch {
            continue;
          }

          if (payload.type === "meta") {
            setStatus(
              `Synced (${payload.transcript_language || "captions"}) · Streaming notes...`,
              "loading"
            );
            setInteractiveFeaturesEnabled(true);
          } else if (payload.type === "chunk" && payload.text) {
            const shouldAutoScroll =
              notesScroll.scrollHeight - notesScroll.scrollTop - notesScroll.clientHeight < 90;

            state.notesMarkdown += payload.text;
            notesEmpty.classList.add("hidden");
            notesOutput.classList.remove("hidden");
            notesOutput.innerHTML = renderMarkdown(state.notesMarkdown);
            downloadMdBtn.disabled = state.notesMarkdown.trim().length === 0;

            if (shouldAutoScroll) {
              notesScroll.scrollTop = notesScroll.scrollHeight;
            }
          } else if (payload.type === "done") {
            streamCompleted = true;
            setStatus(`Synced & Ready (${selectedLanguage})`, "idle");
          } else if (payload.type === "error") {
            throw new Error(payload.error || "Streaming error occurred.");
          }
        }
      }

      if (!streamCompleted && state.notesMarkdown.trim().length > 0) {
        setStatus(`Synced & Ready (${selectedLanguage})`, "idle");
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      setStatus(err.message || "Failed to analyze video.", "error");
      notesEmpty.classList.add("hidden");
      notesOutput.classList.remove("hidden");
      if (!state.notesMarkdown) {
        notesOutput.innerHTML = `<blockquote><strong>Error:</strong> ${escapeHtml(
          err.message || "Unable to analyze this video."
        )}</blockquote>`;
      }
    } finally {
      if (state.abortController === controller) {
        state.abortController = null;
      }
      state.isStreaming = false;
      analyzeBtn.disabled = false;
      analyzeBtn.querySelector(".btn-label").textContent = "Analyze Video";
    }
  }

  analyzeForm.addEventListener("submit", handleAnalyzeSubmit);

  // ---------- Chat with Video ----------

  function appendChatBubble(role, content, isPending = false) {
    chatEmpty.classList.add("hidden");
    const bubble = document.createElement("div");
    bubble.className = `chat-bubble ${role}`;
    if (isPending) {
      bubble.textContent = content;
    } else if (role === "assistant") {
      bubble.innerHTML = renderMarkdown(content);
    } else {
      bubble.textContent = content;
    }
    chatMessages.appendChild(bubble);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    return bubble;
  }

  async function handleChatSubmit(event) {
    event.preventDefault();
    const question = chatInput.value.trim();
    if (!question || !state.videoId) return;

    chatInput.value = "";
    chatInput.disabled = true;
    chatSendBtn.disabled = true;

    appendChatBubble("user", question);
    const pendingBubble = appendChatBubble("assistant", "Thinking...", true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          video_id: state.videoId,
          language: languageSelect.value,
          history: state.chatHistory,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || `Chat request failed (${response.status})`);
      }

      pendingBubble.innerHTML = renderMarkdown(data.answer);
      state.chatHistory.push({ role: "user", content: question });
      state.chatHistory.push({ role: "assistant", content: data.answer });
    } catch (err) {
      pendingBubble.innerHTML = `<blockquote><strong>Error:</strong> ${escapeHtml(
        err.message || "Could not get answer."
      )}</blockquote>`;
    } finally {
      chatInput.disabled = false;
      chatSendBtn.disabled = false;
      chatInput.focus();
      chatMessages.scrollTop = chatMessages.scrollHeight;
    }
  }

  chatForm.addEventListener("submit", handleChatSubmit);

  // ---------- Auto-Quiz ----------

  function updateQuizScoreBanner() {
    const total = state.quizQuestions.length;
    if (!total) {
      quizScore.textContent = "5-Question Revision Check";
      return;
    }
    if (state.quizAnsweredCount === total) {
      quizScore.textContent = `Final Score: ${state.quizCorrectCount} / ${total}`;
    } else {
      quizScore.textContent = `Score: ${state.quizCorrectCount} / ${total} (${state.quizAnsweredCount} answered)`;
    }
  }

  function renderQuiz(questions) {
    state.quizQuestions = questions;
    state.quizAnsweredCount = 0;
    state.quizCorrectCount = 0;
    updateQuizScoreBanner();

    quizEmpty.classList.add("hidden");
    quizContainer.classList.remove("hidden");
    quizContainer.innerHTML = "";

    questions.forEach((q, qIndex) => {
      const card = document.createElement("div");
      card.className = "quiz-card";

      const title = document.createElement("p");
      title.className = "quiz-question";
      title.innerHTML = `${qIndex + 1}. ${formatInlineMarkdown(q.question)}`;
      card.appendChild(title);

      const optionsWrap = document.createElement("div");
      optionsWrap.className = "quiz-options";

      const explanationEl = document.createElement("div");
      explanationEl.className = "quiz-explanation hidden";
      explanationEl.innerHTML = formatInlineMarkdown(q.explanation || "");

      const optionButtons = [];
      (q.options || []).forEach((optText, optIndex) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-option";
        btn.innerHTML = `${String.fromCharCode(65 + optIndex)}. ${formatInlineMarkdown(optText)}`;

        btn.addEventListener("click", () => {
          if (card.dataset.answered === "true") return;
          card.dataset.answered = "true";
          state.quizAnsweredCount += 1;

          const isCorrect = optIndex === q.correct_index;
          if (isCorrect) {
            state.quizCorrectCount += 1;
            btn.classList.add("correct");
          } else {
            btn.classList.add("incorrect");
            if (optionButtons[q.correct_index]) {
              optionButtons[q.correct_index].classList.add("correct");
            }
          }

          optionButtons.forEach((b) => {
            b.disabled = true;
          });
          explanationEl.classList.remove("hidden");
          updateQuizScoreBanner();
        });

        optionButtons.push(btn);
        optionsWrap.appendChild(btn);
      });

      card.appendChild(optionsWrap);
      card.appendChild(explanationEl);
      quizContainer.appendChild(card);
    });
  }

  async function handleGenerateQuiz() {
    if (!state.videoId) return;
    generateQuizBtn.disabled = true;
    const originalLabel = generateQuizBtn.textContent;
    generateQuizBtn.textContent = "Generating...";
    quizScore.textContent = "Generating 5 revision MCQs...";

    try {
      const response = await fetch("/api/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_id: state.videoId,
          language: languageSelect.value,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.detail || `Quiz generation failed (${response.status})`);
      }

      renderQuiz(data.questions || []);
      generateQuizBtn.textContent = "Regenerate Quiz";
    } catch (err) {
      quizScore.textContent = "Quiz generation failed";
      quizEmpty.classList.add("hidden");
      quizContainer.classList.remove("hidden");
      quizContainer.innerHTML = `<div class="quiz-card"><blockquote><strong>Error:</strong> ${escapeHtml(
        err.message || "Could not generate quiz."
      )}</blockquote></div>`;
      generateQuizBtn.textContent = originalLabel;
    } finally {
      generateQuizBtn.disabled = false;
    }
  }

  generateQuizBtn.addEventListener("click", handleGenerateQuiz);

  // ---------- Download .md ----------

  function handleDownloadMarkdown() {
    const content = state.notesMarkdown.trim();
    if (!content) return;

    const header = `# ClipSync-Live Notes (${state.language})\n\nVideo ID: \`${state.videoId || "unknown"}\`\n\n---\n\n`;
    const blob = new Blob([header + content + "\n"], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `clipsync-${state.videoId || "notes"}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  downloadMdBtn.addEventListener("click", handleDownloadMarkdown);

  // Initialize YouTube IFrame API on startup
  loadYouTubeIframeAPI();
})();
