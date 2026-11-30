import * as PDFLib from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import { FONT } from "./font.mjs";
import './offer-layout.js';

export async function createOffer(model, loadPhoto) {
  return globalThis.PodborOfferLayout.renderOffer(PDFLib, fontkit, FONT, model, loadPhoto);
}
