/* ===== Scrap Analysis · Admin upload config (separate file — erp.js ছোঁয়া হয়নি) =====
   Load ORDER: erp.js এর ঠিক পরে।  admin.html এবং material-allocation.html — দুই জায়গায়:
   <script src="erp.js"></script>
   <script src="scrap-pack.js"></script>
   Admin → Data Manager → Production & Planning → "Scrap Analysis" sub-module (নাম-এ "scrap" থাকলেই ধরবে)
   Excel: প্রথম sheet, প্রথম সারি = column নাম (Scrap.xlsx-এর মতো)। এক সারি = এক machine × shift × দিন। */
ERP.PACK.scrap = {
  match: /scrap/i,
  dims: ["date", "bayname", "shifttime", "mcno", "modelname", "colorname", "toolno", "productcategory", "group", "materialtype", "mctype"],
  upper: ["bayname", "shifttime", "mcno", "modelname", "colorname", "toolno", "productcategory", "group", "materialtype", "mctype"],
  meas: ["goodproduction", "totalproduction", "totalscrapqty",
    "scrapshortmold", "scrapcolorchange", "scrapflowmark", "scrapotherscrap", "scrapoilgrease",
    "scrapexcessflash", "scrapmoldclean", "scrapstartup", "scrapburnpinmark", "scrapwatermark",
    "materialconsumptioninkg", "materialrecycled"],
  need: ["date", "totalscrapqty", "totalproduction"]
};
/* Scrap % = Σ totalscrapqty ÷ Σ totalproduction  (ratio জমা হয় না, পেজ হিসাব করে) */
