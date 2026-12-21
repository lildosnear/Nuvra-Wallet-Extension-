import qrcode from 'qrcode-generator'

// Real QR encoding of the receive address. Error correction level Q
// (about 25 percent) so the centre logo badge can sit over the code
// without breaking a scan. Type number 0 lets the library pick the
// smallest version that fits the address.
export function qrMatrix(text) {
  const qr = qrcode(0, 'Q')
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const rows = []
  for (let r = 0; r < count; r++) {
    const row = []
    for (let c = 0; c < count; c++) row.push(qr.isDark(r, c))
    rows.push(row)
  }
  return rows
}
