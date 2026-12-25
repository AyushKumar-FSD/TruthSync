"""Render only scanned pages and serialize PDFium calls."""

from functools import lru_cache
from threading import Lock

lock = Lock()


@lru_cache(maxsize=1)
def reader():
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)


def extract(data, pages):
    import numpy as np
    import pypdfium2 as pdfium

    with lock, pdfium.PdfDocument(data) as pdf:
        for i, text in enumerate(pages):
            if text.strip():
                continue
            page = pdf[i]
            scale = min(2, 2200 / max(page.get_size()))
            bitmap = page.render(scale=scale)
            lines, _ = reader()(np.asarray(bitmap.to_pil().convert("RGB")))
            pages[i] = "\n".join(line[1] for line in lines or [])
            bitmap.close()
            page.close()
