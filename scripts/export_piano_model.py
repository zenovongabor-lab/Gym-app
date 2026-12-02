"""Builds public/models/piano/piano_note.onnx from the official pretrained piano-transcription checkpoint.

Qiuqiang Kong et al., "High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times",
arXiv:2010.01815. Weights: https://doi.org/10.5281/zenodo.4034264 (CC-BY-4.0). Weights are converted unmodified.
Requires: torch, onnx, onnxruntime, piano_transcription_inference (pip).
"""
import os, sys, urllib.request
import numpy as np, torch

URL = "https://zenodo.org/record/4034264/files/CRNN_note_F1%3D0.9677_pedal_F1%3D0.9186.pth?download=1"
root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
out = os.path.join(root, "public", "models", "piano", "piano_note.onnx")
os.makedirs(os.path.dirname(out), exist_ok=True)
if os.path.exists(out) and os.path.getsize(out) > 90_000_000:
    print("piano model already present"); sys.exit(0)

ckpt = os.path.join(root, "node_modules", ".cache", "kong_piano.pth")
os.makedirs(os.path.dirname(ckpt), exist_ok=True)
if not os.path.exists(ckpt):
    print("downloading checkpoint (172 MB)...")
    urllib.request.urlretrieve(URL, ckpt)

from piano_transcription_inference.models import Regress_onset_offset_frame_velocity_CRNN

# safe loader: plain tensors only, no arbitrary pickled code
ck = torch.load(ckpt, map_location="cpu", weights_only=True)
sd = ck["model"]["note_model"] if "note_model" in ck["model"] else ck["model"]
m = Regress_onset_offset_frame_velocity_CRNN(frames_per_second=100, classes_num=88)
print(m.load_state_dict(sd, strict=False)); m.eval()


class Wrap(torch.nn.Module):
    def __init__(self, m):
        super().__init__(); self.m = m

    def forward(self, x):
        o = self.m(x)
        return o["reg_onset_output"], o["reg_offset_output"], o["frame_output"], o["velocity_output"]


w = Wrap(m).eval()
x = torch.randn(1, 160000) * 0.1
with torch.no_grad():
    ref = w(x)
torch.onnx.export(w, x, out, input_names=["audio"], output_names=["onset", "offset", "frame", "velocity"],
                  opset_version=17, dynamo=False, do_constant_folding=True)
import onnxruntime as ort
res = ort.InferenceSession(out, providers=["CPUExecutionProvider"]).run(None, {"audio": x.numpy()})
err = max(float(np.abs(a.numpy() - b).max()) for a, b in zip(ref, res))
print("max abs diff vs PyTorch:", err)
assert err < 1e-4, "ONNX export does not match PyTorch"
print("wrote", out, os.path.getsize(out), "bytes")
