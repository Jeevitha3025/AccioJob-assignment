// Reply languages for Genie, and the words that count as a clear yes or no in them.
export const LANGUAGES = ["auto", "English", "Hindi", "Tamil", "Telugu", "Kannada", "Marathi", "Bengali"] as const;
export type Language = (typeof LANGUAGES)[number];

// The whole message has to be a yes: "yes but make it two" must not place an order.
export const NATIVE_YES = /^\s*(हाँ|हां|हा|होय|ஆம்|ஆமாம்|ஆமா|అవును|ಹೌದು|হ্যাঁ|হ্যা)(\s+(जी|करो|कर दो))?[\s.!।]*$/;
export const NATIVE_NO = /^\s*(नहीं|नही|नको|இல்லை|வேண்டாம்|వద్దు|కాదు|ಬೇಡ|ಇಲ್ಲ|না)[\s.!।]*$/;
