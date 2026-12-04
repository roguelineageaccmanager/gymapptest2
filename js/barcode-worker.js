/* global importScripts, ZXing */
importScripts('../vendor/food-scan/zxing.min.js');
self.onmessage=({data:{payload}})=>{
  try {
    const {width,height,data}=payload;
    const luminance=new Uint8ClampedArray(width*height);
    for(let i=0;i<luminance.length;i++)luminance[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])/4;
    const bitmap=new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.RGBLuminanceSource(luminance,width,height)));
    self.postMessage({status:'resolve',data:new ZXing.MultiFormatReader().decode(bitmap).getText()});
  }catch{self.postMessage({status:'reject',data:'No barcode found. Type the number under the barcode.'});}
};
