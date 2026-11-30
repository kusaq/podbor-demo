/* Browser adapter for the shared commercial offer layout. */
(function () {
'use strict';
async function createOffer(model, loadPhoto) {
  if (!window.PDFLib || !window.fontkit || !window.PodborOfferLayout) throw new Error('Библиотеки PDF ещё не загрузились');
  const response = await fetch('assets/NotoSans-Regular.ttf');
  if (!response.ok) throw new Error('Не удалось загрузить шрифт PDF');
  return window.PodborOfferLayout.renderOffer(window.PDFLib, window.fontkit, await response.arrayBuffer(), model, loadPhoto);
}
function download(bytes, name) {
  var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  var link = document.createElement('a'); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}
window.PodborPdf = { createOffer: createOffer, download: download };
})();
