/** Whether a message may be about finding real products. Small, so a page can test every message without the chat rules. */
const LOOK_FOR = /\b(show|find|search|suggest|recommend|browse|looking for|options?|which|buy|shop(ping)? for|purchase|available|alternatives?)\b/i, REAL = /\b(real|actual|products?|brands?|catalogue|catalog)\b/i;
const NOT = /\b(lights?|lighting|lamps?|floors?|flooring|tiles?|walls?|paint|quotes?|quotations?|vendors?|makers?|3d|version|day|evening|night)\b/i;
export const mayAskForProducts = (text: string): boolean => text.length <= 300 && (LOOK_FOR.test(text) || REAL.test(text)) && (!NOT.test(text) || REAL.test(text));

/** Whether a message may be asking for a photo-quality image of the design. */
export const mayAskForImage = (text: string): boolean =>
  text.length <= 160 && /\b(photo[- ]?(quality|realistic)|realistic|render(ed|ing|s)?|(photo|picture|image)s? of (the|my|our|this|it))\b/i.test(text) && !/\b(like (this|the|that)|add|remove|move|replace|upload|colou?rs? (from|of))\b/i.test(text);
