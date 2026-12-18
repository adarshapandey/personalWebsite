import { chatEvents, shortHistory, TURNSTILE_ACTION, USER_LIMIT } from './chat-protocol.mjs';

const WIDGET = `
  <div class="portfolio-chat" data-portfolio-chat hidden>
    <button class="portfolio-chat__launcher" type="button" aria-controls="portfolio-chat-panel" aria-expanded="false">
      <ion-icon name="chatbubble-ellipses-outline" aria-hidden="true"></ion-icon>
      Ask my AI
    </button>

    <section class="portfolio-chat__panel" id="portfolio-chat-panel" role="dialog" aria-labelledby="portfolio-chat-title" hidden>
      <header class="portfolio-chat__header">
        <div>
          <h2 id="portfolio-chat-title">Adarsha’s AI</h2>
          <p>Ask about my research and work</p>
        </div>
        <button class="portfolio-chat__icon-button" type="button" data-chat-clear aria-label="Clear conversation" title="Clear conversation">
          <span aria-hidden="true">Clear</span>
        </button>
        <button class="portfolio-chat__icon-button" type="button" data-chat-close aria-label="Minimize chat" title="Minimize chat">
          <span aria-hidden="true">−</span>
        </button>
      </header>

      <p class="portfolio-chat__privacy" id="portfolio-chat-privacy">
        Please avoid sharing sensitive information.
      </p>

      <div class="portfolio-chat__transcript" aria-label="Conversation" role="region" tabindex="0">
        <p class="portfolio-chat__message">Hi! I’m Adarsha’s AI assistant. What would you like to know?</p>
        <div class="portfolio-chat__suggestions" aria-label="Suggested questions">
          <button type="button">What is Adarsha researching?</button>
          <button type="button">Where did Adarsha study?</button>
          <button type="button">What projects has he worked on?</button>
        </div>
        <div data-chat-messages></div>
        <div data-chat-farewell hidden>
          <p class="portfolio-chat__message"><span class="portfolio-chat__sr">Adarsha’s AI </span><span data-chat-farewell-text></span></p>
          <a class="portfolio-chat__contact" href="https://www.linkedin.com/in/adarsha-pandey/" target="_blank" rel="noopener noreferrer">
            <span data-chat-farewell-link-label></span> <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>

      <div class="portfolio-chat__footer">
        <div data-chat-verification hidden></div>
        <p class="portfolio-chat__status" role="status" data-chat-status></p>
        <p class="portfolio-chat__sr" role="status" data-chat-announcement></p>
        <form class="portfolio-chat__form" autocomplete="off">
          <label class="portfolio-chat__sr" for="portfolio-chat-question">Your question</label>
          <textarea id="portfolio-chat-question" rows="1" placeholder="Ask a question…" aria-describedby="portfolio-chat-privacy"></textarea>
          <button class="portfolio-chat__send" type="submit">Send</button>
          <button class="portfolio-chat__send" type="button" data-chat-stop hidden>Stop</button>
        </form>
      </div>
    </section>
  </div>
`;

const API = '/api/portfolio-chat';
const FAREWELL_STORAGE_KEY = 'portfolio-chat-farewell';
const OFFLINE = 'Chat is temporarily unavailable. You can try again in a moment.';
const INTERRUPTED = 'The reply was interrupted. You can send another question if you have a question left.';
const ERRORS = {
  VERIFY_REQUIRED: 'Please complete the verification to continue.',
  BUSY: 'The assistant is busy right now. Please try again shortly.',
  IN_PROGRESS: 'A reply is already running for this session. Please try again shortly.',
  RATE_LIMIT: 'You’re sending questions quickly. Please wait a moment and try again.',
  INVALID_REQUEST: 'Chat couldn’t accept that question. Try a shorter message or clear the conversation.',
  UNAVAILABLE: OFFLINE
};
const FAREWELLS = [
  {
    text: "Five questions in, and you’re still curious? My friend, at this point you should probably just talk to Adarsha himself. I’m good, but he’s the original.",
    link: 'Connect with Adarsha'
  },
  {
    text: "That's quite the interview you've put me through. 😂\nI think it's time to bring in the main character. I'm just the chatbot, after all.",
    link: 'Connect with Adarsha'
  },
  {
    text: "I see you're a curious one! I like that.\nBut why settle for the AI version when you can get the real deal?",
    link: 'Meet Adarsha'
  },
  {
    text: "I'm starting to think Adarsha needs to make an appearance here. You've got questions, and he's got the answers I can't take credit for.",
    link: 'Meet the man himself'
  },
  {
    text: "I could tell you more, but I wouldn't want to pretend I'm the most interesting person in this conversation.\nThat title belongs to Adarsha.",
    link: 'Connect with Adarsha'
  },
  {
    text: "I hate to break it to you, but I'm not the main character here.\nAdarsha is. I'm just the supporting cast with excellent response time.",
    link: 'Meet Adarsha'
  },
  {
    text: 'At some point, you have to stop asking the messenger and go straight to the source.\nLucky for you, I know just the guy.',
    link: "Adarsha's LinkedIn"
  },
  {
    text: "I could keep impressing you, but why settle for the trailer when you can meet the director?\nAdarsha's the man you're looking for.",
    link: 'Meet Adarsha'
  },
  {
    text: "I'm flattered you've been spending so much time with me. Really.\nBut there's a real human behind this digital charm, and I hear he's pretty interesting too.",
    link: 'Go meet Adarsha'
  },
  {
    text: "Well, I've done my best impression of Adarsha. Now it's time for the real thing.\nTrust me, the original is worth meeting.",
    link: 'Connect with Adarsha'
  }
];

class SessionComplete extends Error {}

function savedFarewell() {
  try {
    const saved = JSON.parse(localStorage.getItem(FAREWELL_STORAGE_KEY));
    if (!saved || !Number.isFinite(saved.expires)) return null;
    if (saved.expires <= Date.now()) {
      localStorage.removeItem(FAREWELL_STORAGE_KEY);
      return null;
    }
    if (Number.isInteger(saved.index) && saved.index >= 0 && saved.index < FAREWELLS.length) {
      return saved;
    }
  } catch {
    // Restricted browser storage still allows chat in the current page.
  }
  return null;
}

function saveFarewell(value) {
  try {
    if (value) localStorage.setItem(FAREWELL_STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(FAREWELL_STORAGE_KEY);
  } catch {
    // The current page still keeps the farewell in memory.
  }
}

function mountChat(root) {
  const find = selector => root.querySelector(selector);
  const launcher = find('.portfolio-chat__launcher');
  const panel = find('.portfolio-chat__panel');
  const close = find('[data-chat-close]');
  const clear = find('[data-chat-clear]');
  const transcript = find('.portfolio-chat__transcript');
  const messages = find('[data-chat-messages]');
  const suggestions = find('.portfolio-chat__suggestions');
  const farewell = find('[data-chat-farewell]');
  const farewellText = find('[data-chat-farewell-text]');
  const farewellLink = farewell.querySelector('a');
  const farewellLinkLabel = find('[data-chat-farewell-link-label]');
  const verification = find('[data-chat-verification]');
  const status = find('[data-chat-status]');
  const announcement = find('[data-chat-announcement]');
  const form = find('.portfolio-chat__form');
  const question = find('textarea');
  const send = find('[type="submit"]');
  const stop = find('[data-chat-stop]');

  const turns = [];
  let active;
  let session = null;
  let farewellShown = false;
  let statusTask;
  let expiryTimer;
  let retryTimer;
  let retryUntil = 0;
  let turnstileScript;
  let widget;
  let widgetSiteKey;
  let widgetVersion = 0;
  let verificationToken;

  function scrollToLatest(force = false) {
    if (force || transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 80) {
      transcript.scrollTop = transcript.scrollHeight;
    }
  }

  function showStatus(text) {
    if (status.textContent !== text) status.textContent = text;
  }

  function updateControls() {
    const closed = farewellShown && !active;
    const justClosed = closed && farewell.hidden;
    const focusSend = form.contains(document.activeElement) && closed;
    farewell.hidden = !closed;
    form.hidden = closed;
    suggestions.hidden = closed || messages.hasChildNodes();
    question.readOnly = Boolean(active);
    send.hidden = Boolean(active?.generating);
    stop.hidden = !active?.generating;
    send.disabled = Boolean(active) || Date.now() < retryUntil;
    clear.disabled = Boolean(active) || !messages.hasChildNodes();

    if (justClosed) {
      removeVerification();
      announcement.textContent = farewellText.textContent;
      scrollToLatest(true);
    }
    if (focusSend) farewellLink.focus();
  }

  function addMessage(text, role) {
    const entry = document.createElement('p');
    entry.className = 'portfolio-chat__message';
    if (role === 'user') entry.classList.add('portfolio-chat__message--user');
    const label = document.createElement('span');
    label.className = 'portfolio-chat__sr';
    label.textContent = role === 'user' ? 'You ' : 'Adarsha’s AI ';
    entry.append(label, document.createTextNode(text));
    messages.append(entry);
    return entry;
  }

  function showFarewell(index) {
    const { text, link } = FAREWELLS[index];
    farewellText.textContent = text;
    farewellLinkLabel.textContent = link;
    farewellShown = true;
  }

  function setSession(data, remaining) {
    const expires = data.expires ?? undefined;
    const saved = savedFarewell();
    if (remaining === 0 && saved && saved.expires === expires) {
      showFarewell(saved.index);
    } else if (remaining > 0 || session?.expires !== expires) {
      farewellShown = false;
      if (saved) saveFarewell(null);
    }
    session = expires ? { expires } : { siteKey: data.siteKey };
    clearTimeout(expiryTimer);
    if (session.expires) {
      removeVerification();
      expiryTimer = setTimeout(() => {
        session = null;
        farewellShown = false;
        retryUntil = 0;
        updateControls();
        if (!panel.hidden && !active) void refreshStatus();
      }, Math.max(0, session.expires - Date.now()));
    }
  }

  async function readStatus(response) {
    const remaining = response.headers.get('X-Chat-Remaining');
    if (!response.ok || !/^[0-5]$/.test(remaining)) throw new Error(OFFLINE);
    const data = await response.json();
    if (!Number.isFinite(data.expires) && !data.siteKey) throw new Error(OFFLINE);
    setSession(data, Number(remaining));
    updateControls();
    if (session.siteKey && !panel.hidden) void renderVerification(session.siteKey);
  }

  function refreshStatus() {
    if (!statusTask) {
      statusTask = (async () => {
        try {
          await readStatus(await fetch(API, {
            cache: 'no-store',
            signal: AbortSignal.timeout(8_000)
          }));
          return true;
        } catch {
          if (!active && !farewellShown) showStatus(OFFLINE);
          return false;
        }
      })().finally(() => { statusTask = null; });
    }
    return statusTask;
  }

  function loadTurnstile() {
    if (!turnstileScript) {
      turnstileScript = new Promise((resolve, reject) => {
        if (window.turnstile) {
          resolve(window.turnstile);
          return;
        }
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        function fail() {
          script.remove();
          reject(new Error(OFFLINE));
        }
        const timeout = setTimeout(fail, 10_000);
        script.addEventListener('load', () => {
          clearTimeout(timeout);
          if (window.turnstile) resolve(window.turnstile);
          else fail();
        }, { once: true });
        script.addEventListener('error', () => {
          clearTimeout(timeout);
          fail();
        }, { once: true });
        document.head.append(script);
      }).catch(cause => {
        turnstileScript = null;
        throw cause;
      });
    }
    return turnstileScript;
  }

  function removeVerification() {
    widgetVersion++;
    if (widget !== undefined) window.turnstile.remove(widget);
    widget = undefined;
    widgetSiteKey = undefined;
    verificationToken = undefined;
    verification.hidden = true;
  }

  async function renderVerification(siteKey) {
    if (widgetSiteKey === siteKey) return;
    removeVerification();
    widgetSiteKey = siteKey;
    const version = widgetVersion;
    try {
      const turnstile = await loadTurnstile();
      if (version !== widgetVersion || session?.siteKey !== siteKey) return;
      verification.hidden = false;
      const compact = verification.clientWidth < 300;
      widget = turnstile.render(verification, {
        sitekey: siteKey,
        action: TURNSTILE_ACTION,
        size: compact ? 'compact' : 'flexible',
        theme: 'auto',
        appearance: 'interaction-only',
        callback(token) {
          verificationToken = token;
          if (!active && [ERRORS.VERIFY_REQUIRED, OFFLINE].includes(status.textContent)) showStatus('');
        },
        'expired-callback': () => { verificationToken = undefined; },
        'timeout-callback': () => { verificationToken = undefined; },
        'error-callback': () => {
          verificationToken = undefined;
          if (!active) showStatus(OFFLINE);
        }
      });
    } catch {
      if (version !== widgetVersion) return;
      removeVerification();
      if (!active) showStatus(OFFLINE);
    }
  }

  function toggle(open) {
    launcher.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    if (open) {
      (farewellShown ? farewellLink : question).focus({ preventScroll: true });
      if (!active) void refreshStatus();
      scrollToLatest(true);
    } else {
      launcher.focus();
    }
  }

  function applyRetry(response) {
    const header = response.headers.get('Retry-After');
    if (!header) return;
    const time = /^\d+$/.test(header) ? Date.now() + Number(header) * 1000 : Date.parse(header);
    if (!Number.isFinite(time) || time <= Date.now()) return;
    retryUntil = time;
    clearTimeout(retryTimer);
    function unlock() {
      const wait = retryUntil - Date.now();
      if (wait > 0) retryTimer = setTimeout(unlock, Math.min(wait, 2_147_483_647));
      else updateControls();
    }
    unlock();
  }

  async function post(payload, signal) {
    const response = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal
    });
    if (response.ok) return response;
    applyRetry(response);
    const data = await response.json().catch(() => ({}));
    if (data.code === 'SESSION_COMPLETE') throw new SessionComplete();
    if (data.code === 'VERIFY_REQUIRED' && session?.expires) {
      session = null;
    }
    throw new Error(Object.hasOwn(ERRORS, data.code) ? ERRORS[data.code] : OFFLINE);
  }

  async function submit() {
    const text = question.value.trim();
    if (!text || active || farewellShown || Date.now() < retryUntil) return;
    if ([...text].length > USER_LIMIT || !text.isWellFormed()) {
      showStatus('Please keep your question to 1,000 characters.');
      question.focus();
      return;
    }

    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(100_000)]);
    const focusWasOnSend = document.activeElement === send;
    active = { controller, generating: false };
    announcement.textContent = '';
    updateControls();
    showStatus('Connecting…');
    let sending;
    let received;
    let user;
    let reply;
    let answer = '';
    let finish;

    try {
      if ((statusTask || !session) && !await refreshStatus()) throw new Error(OFFLINE);
      if (!session.expires) {
        if (!verificationToken) {
          void renderVerification(session.siteKey);
          throw new Error(ERRORS.VERIFY_REQUIRED);
        }
        const token = verificationToken;
        verificationToken = undefined;
        try {
          await readStatus(await post({ turnstileToken: token }, signal));
        } finally {
          if (widget !== undefined) window.turnstile.reset(widget);
        }
      }
      active.generating = true;
      sending = true;
      user = addMessage(text, 'user');
      question.value = '';
      showStatus('Waiting for a reply…');
      updateControls();
      if (focusWasOnSend && !panel.hidden && document.activeElement === document.body) stop.focus();
      scrollToLatest(true);

      const response = await post({ messages: shortHistory(turns, text), stream: true, max_tokens: 512 }, signal);
      received = true;
      if (!response.body || !response.headers.get('Content-Type')?.startsWith('text/event-stream')) {
        throw new Error(OFFLINE);
      }
      for await (const event of chatEvents(response.body)) {
        if (event.text) {
          const follow = transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 80;
          if (!reply) reply = addMessage('', 'assistant');
          answer += event.text;
          reply.lastChild.appendData(event.text);
          showStatus('');
          scrollToLatest(follow);
        } else {
          finish = event.finish;
        }
      }

      if (answer.trim()) {
        turns.push([{ role: 'user', content: text }, { role: 'assistant', content: answer }]);
        if (turns.length > 11) turns.shift();
        announcement.textContent = answer;
        showStatus(finish === 'length' ? 'The reply ended early. You can ask a follow-up.' : '');
      } else {
        reply?.remove();
        showStatus('The assistant didn’t return an answer. You can try another question.');
      }
    } catch (cause) {
      if (cause instanceof SessionComplete) {
        const index = Math.floor(Math.random() * FAREWELLS.length);
        showFarewell(index);
        if (session?.expires) saveFarewell({ expires: session.expires, index });
        showStatus('');
        return;
      }
      if (controller.signal.aborted) {
        showStatus('Reply stopped.');
      } else if (received) {
        showStatus(INTERRUPTED);
      } else {
        showStatus(cause instanceof Error && Object.values(ERRORS).includes(cause.message) ? cause.message : OFFLINE);
      }
      if (!answer.trim()) {
        user?.remove();
        reply?.remove();
        question.value = text;
      }
      if (sending && !received) await refreshStatus();
    } finally {
      const restoreFocus = document.activeElement === stop ||
        (focusWasOnSend && document.activeElement === document.body);
      active = null;
      updateControls();
      if (restoreFocus && !panel.hidden) (farewellShown ? farewellLink : question).focus();
    }
  }

  launcher.addEventListener('click', () => toggle(panel.hidden));
  close.addEventListener('click', () => toggle(false));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      toggle(false);
    }
  });
  clear.addEventListener('click', () => {
    turns.length = 0;
    messages.replaceChildren();
    question.value = '';
    announcement.textContent = '';
    showStatus('');
    updateControls();
    (farewellShown ? farewellLink : question).focus();
  });
  suggestions.addEventListener('click', event => {
    if (event.target instanceof HTMLButtonElement) {
      question.value = event.target.textContent;
      question.focus();
    }
  });
  question.addEventListener('input', () => {
    if ([...question.value].length > USER_LIMIT) showStatus('Please keep your question to 1,000 characters.');
    else if (status.textContent === 'Please keep your question to 1,000 characters.') showStatus('');
  });
  question.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void submit();
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    void submit();
  });
  stop.addEventListener('click', () => active?.controller.abort());

  const viewport = window.visualViewport;
  if (viewport) {
    const fitViewport = () => {
      root.style.setProperty('--chat-visible-height', `${viewport.height}px`);
      root.style.setProperty('--chat-keyboard', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    viewport.addEventListener('resize', fitViewport);
    viewport.addEventListener('scroll', fitViewport);
  }

  const saved = savedFarewell();
  if (saved) showFarewell(saved.index);
  updateControls();
  root.hidden = false;
}

const template = document.createElement('template');
template.innerHTML = WIDGET;
const root = template.content.firstElementChild;
document.body.append(root);
mountChat(root);
