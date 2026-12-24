// What a plugin may ask to use, in the words of the dashboard. The list is the gadget's: gadget/include/pockon/permissions.h
// (a test compares the two).
const WORDS: Record<string, string> = {
  "messages:send": "Mandar mensagens para a plataforma dele",
  "messages:receive": "Receber mensagens da plataforma dele",
  "notices:show": "Mostrar avisos",
  "motion:read": "Sentir o movimento",
  "home:replace": "Ser a tela inicial",
  "settings:add": "Entrar nos Ajustes do gadget",
  "background:run": "Rodar com o app fechado",
  "talk:answer": "Ouvir você enquanto segura a tela dele",
  "voice:play": "Falar em voz alta",
};

export const known = Object.keys(WORDS);
export const permission = (id: string) => ({ id, words: WORDS[id] ?? id });
