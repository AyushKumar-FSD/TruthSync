"""Install the pinned Apache-2.0 MiniLM NLI model without executing remote code."""

import hashlib
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent / "models"
REPO = "https://huggingface.co/cross-encoder/nli-MiniLM2-L6-H768/resolve/b95119ce93d3e065de6214e38cd4a97b0f2f2c6d/"
EMBED = "https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2/resolve/e8f8c211226b894fcb81acc59f3b34ba3efd5f42/"
FILES = {
    "sentencepiece.bpe.model": (
        EMBED + "sentencepiece.bpe.model",
        "cfc8146abe2a0488e9e2a0c56de7952f7c11ab059eca145a0a727afce0db2865",
    ),
    "embed.json": (
        EMBED + "tokenizer.json",
        "2c3387be76557bd40970cec13153b3bbf80407865484b209e655e5e4729076b8",
    ),
    "embed.onnx": (
        EMBED + "onnx/model_quint8_avx2.onnx",
        "98a01d88b7de996cdea58c32ca71208c09968d143798814b2ea09d3439dc334f",
    ),
    "tokenizer.json": (
        "tokenizer.json",
        "82139106e603ee4e1d5bc99d056ccbed5a92bc24848b1b5a7137c26e00d0dbf6",
    ),
    "model.onnx": (
        "onnx/model_quint8_avx2.onnx",
        "44391a5241a62e0083c1a8899a71e69a092b95aea5ba89e14062925468eceac7",
    ),
}

if __name__ == "__main__":
    ROOT.mkdir(exist_ok=True)
    for name, (remote, digest) in FILES.items():
        target = ROOT / name
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == digest:
            continue
        print("Downloading", name)
        with urlopen(
            remote if remote.startswith("https://") else REPO + remote, timeout=120
        ) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Checksum mismatch for " + name)
        target.write_bytes(data)
