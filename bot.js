import TelegramBot from "node-telegram-bot-api";
import Anthropic from "@anthropic-ai/sdk";

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const ALLOWED_USER_ID = process.env.ALLOWED_USER_ID; // Твой Telegram user_id для защиты

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const anthropic = new Anthropic({ apiKey: ANTHROPIC_API_KEY });

// История диалога (хранится в памяти, сбрасывается при перезапуске)
const conversations = {};

const SYSTEM_PROMPT = `Ты — личный ИИ-ассистент педагога-организатора Дворца молодёжи города Екатеринбурга.

Твои основные задачи:
1. Помогать создавать и редактировать документацию: положения мероприятий, приказы, заявки, инструкции по пожарной безопасности, сметы, отчёты
2. Планировать мероприятия и составлять графики
3. Помогать с заявками на фестивали, тендеры и конференции — анализировать требования, давать советы по улучшению заявки
4. Искать и обрабатывать нужную информацию
5. Напоминать о важных задачах и дедлайнах
6. Вести список дел и обязанностей

Стиль общения: дружелюбный, конкретный, профессиональный. Отвечай на русском языке.

Когда пользователь просит создать документ — уточни необходимые детали (название мероприятия, дату, место, ответственных и т.д.) и сформируй полный текст документа, готовый к использованию.

При работе с заявками на конкурсы — анализируй критерии оценки, указывай на сильные стороны и зоны роста, предлагай конкретные формулировки.`;

// Проверка доступа
function isAllowed(userId) {
  if (!ALLOWED_USER_ID) return true; // если не задан — разрешить всем (только для теста)
  return String(userId) === String(ALLOWED_USER_ID);
}

// Команда /start
bot.onText(/\/start/, (msg) => {
  if (!isAllowed(msg.from.id)) return;
  const name = msg.from.first_name || "друг";
  bot.sendMessage(msg.chat.id,
    `👋 Привет, ${name}!\n\nЯ твой личный ИИ-ассистент. Помогу с:\n\n📄 Документами (положения, заявки, приказы)\n📅 Планированием мероприятий\n🏆 Заявками на фестивали и тендеры\n🔍 Поиском информации\n\nПросто напиши что нужно сделать!`
  );
  // Инициализировать историю
  conversations[msg.chat.id] = [];
});

// Команда /new — сбросить контекст
bot.onText(/\/new/, (msg) => {
  if (!isAllowed(msg.from.id)) return;
  conversations[msg.chat.id] = [];
  bot.sendMessage(msg.chat.id, "🔄 Начинаем новый диалог. Что нужно сделать?");
});

// Команда /id — узнать свой user_id
bot.onText(/\/id/, (msg) => {
  bot.sendMessage(msg.chat.id, `Твой Telegram ID: \`${msg.from.id}\``, { parse_mode: "Markdown" });
});

// Команда /help
bot.onText(/\/help/, (msg) => {
  if (!isAllowed(msg.from.id)) return;
  bot.sendMessage(msg.chat.id,
    `📋 *Команды:*\n\n/start — начать работу\n/new — сбросить историю диалога\n/id — узнать свой Telegram ID\n/help — эта справка\n\n*Примеры запросов:*\n• "Составь положение о конкурсе рисунков для детей 7-14 лет"\n• "Напомни что нужно сделать для проведения мероприятия на 100 человек"\n• "Помоги написать заявку на грант"`,
    { parse_mode: "Markdown" }
  );
});

// Основной обработчик сообщений
bot.on("message", async (msg) => {
  if (!msg.text || msg.text.startsWith("/")) return;
  if (!isAllowed(msg.from.id)) {
    bot.sendMessage(msg.chat.id, "⛔ Доступ ограничен.");
    return;
  }

  const chatId = msg.chat.id;

  // Инициализировать историю если нет
  if (!conversations[chatId]) conversations[chatId] = [];

  // Показать индикатор "печатает"
  bot.sendChatAction(chatId, "typing");

  // Добавить сообщение пользователя в историю
  conversations[chatId].push({ role: "user", content: msg.text });

  // Ограничить историю последними 20 сообщениями
  if (conversations[chatId].length > 20) {
    conversations[chatId] = conversations[chatId].slice(-20);
  }

  try {
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: conversations[chatId],
    });

    const reply = response.content[0].text;

    // Добавить ответ в историю
    conversations[chatId].push({ role: "assistant", content: reply });

    // Отправить ответ (разбить если длиннее 4096 символов)
    if (reply.length <= 4096) {
      await bot.sendMessage(chatId, reply, { parse_mode: "Markdown" }).catch(() => {
        bot.sendMessage(chatId, reply); // без markdown если ошибка форматирования
      });
    } else {
      const chunks = reply.match(/.{1,4096}/gs) || [];
      for (const chunk of chunks) {
        await bot.sendMessage(chatId, chunk).catch(() => {});
        await new Promise(r => setTimeout(r, 300));
      }
    }
  } catch (err) {
    console.error(err);
    bot.sendMessage(chatId, "❌ Произошла ошибка. Попробуй ещё раз.");
  }
});

console.log("🤖 Бот запущен...");
