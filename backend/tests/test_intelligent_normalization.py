import io
import base64
import pytest
from PIL import Image
from app.services.vision.image import _fit_crop_to_card, fit_image_data_url_to_card, _CARD_CANVAS_W, _CARD_CANVAS_H

def create_sample_garment_png(w: int, h: int, color=(255, 0, 0, 255)) -> bytes:
    """Create a sample RGBA PNG bytes of specified dimensions with non-transparent pixels."""
    img = Image.new("RGBA", (w, h), color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()

def test_fit_crop_to_card_dimensions_and_margin():
    """Verify _fit_crop_to_card creates a 900x1200 canvas and fits item within 0.90 safety margin."""
    raw_png = create_sample_garment_png(500, 500)
    fitted_bytes, mime = _fit_crop_to_card(raw_png, crop_mime="image/png")
    
    assert mime == "image/png"
    img = Image.open(io.BytesIO(fitted_bytes))
    assert img.size == (_CARD_CANVAS_W, _CARD_CANVAS_H)
    assert img.size == (900, 1200)

    # Get non-transparent bounding box on the 900x1200 canvas
    bbox = img.getbbox()
    assert bbox is not None
    bw = bbox[2] - bbox[0]
    bh = bbox[3] - bbox[1]

    # The garment should occupy max 90% of the canvas (max 810px width or 1080px height)
    assert bw <= int(900 * 0.90) + 2
    assert bh <= int(1200 * 0.90) + 2

def test_fit_image_data_url_to_card():
    """Verify fit_image_data_url_to_card formats base64 data URLs correctly with 0.90 margin."""
    raw_png = create_sample_garment_png(400, 800)
    b64_str = base64.b64encode(raw_png).decode("ascii")
    data_url = f"data:image/png;base64,{b64_str}"

    fitted_url = fit_image_data_url_to_card(data_url)
    assert fitted_url is not None
    assert fitted_url.startswith("data:image/png;base64,")

    header, encoded = fitted_url.split(",", 1)
    fitted_bytes = base64.b64decode(encoded)
    img = Image.open(io.BytesIO(fitted_bytes))
    assert img.size == (900, 1200)

    bbox = img.getbbox()
    assert bbox is not None
    bh = bbox[3] - bbox[1]
    assert bh <= int(1200 * 0.90) + 2

def test_tilted_garment_deskew_and_extended_fit():
    """Verify that a tilted rectangular garment PNG is deskewed upright and scaled to 0.90 margin."""
    garment = Image.new("RGBA", (100, 400), (0, 0, 255, 255))
    canvas = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
    canvas.paste(garment, (250, 100))
    tilted_img = canvas.rotate(35, expand=True)

    buf = io.BytesIO()
    tilted_img.save(buf, format="PNG")
    tilted_bytes = buf.getvalue()

    fitted_bytes, mime = _fit_crop_to_card(tilted_bytes, crop_mime="image/png")
    out_img = Image.open(io.BytesIO(fitted_bytes))
    assert out_img.size == (900, 1200)

    bbox = out_img.getbbox()
    assert bbox is not None
    bh = bbox[3] - bbox[1]
    assert bh >= 900
    assert bh <= int(1200 * 0.90) + 10


def test_fit_crop_to_card_preserves_enclosed_hijab_face_cutout():
    """Large enclosed transparent cutouts (such as an excised model face inside a hijab) must stay transparent."""
    import numpy as np

    H, W = 400, 300
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    # Opaque hijab fabric ring (solid dark jersey)
    arr[40:360, 40:260] = [30, 30, 34, 255]
    # Large enclosed transparent face cutout (130x100) containing concealed skin-toned RGB
    arr[95:225, 100:200, :3] = [190, 130, 100]
    arr[95:225, 100:200, 3] = 0

    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGBA").save(buf, format="PNG")
    fitted_bytes, mime = _fit_crop_to_card(buf.getvalue(), crop_mime="image/png")
    assert mime == "image/png"

    out_arr = np.array(Image.open(io.BytesIO(fitted_bytes)).convert("RGBA"))
    # Card center around the face opening (middle upper-center of 900x1200 canvas) must stay transparent
    ys, xs = np.where(out_arr[:, :, 3] >= 250)
    assert len(ys) > 0
    cy = int((ys.min() + ys.max()) * 0.43)
    cx = int((xs.min() + xs.max()) * 0.50)
    assert out_arr[cy, cx, 3] == 0, f"Expected face cutout center alpha == 0, got {out_arr[cy, cx, 3]}"
    # Surrounding hijab crown above face opening remains solid opaque >= 250
    crown_y = int(ys.min() + 0.06 * (ys.max() - ys.min()))
    assert out_arr[crown_y, cx, 3] >= 250


def test_fit_crop_to_card_heals_tiny_pinhole_and_semitransparent_core():
    """Tiny interior noise pinholes and semi-transparent core patches should still be sealed to >= 250."""
    import numpy as np

    H, W = 240, 240
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    arr[20:220, 20:220] = [220, 220, 220, 255]
    # Tiny 4x4 interior matte pinhole
    arr[90:94, 90:94, 3] = 0
    # Semi-transparent interior salience dropout patch
    arr[140:160, 140:160, 3] = 180

    buf = io.BytesIO()
    Image.fromarray(arr, mode="RGBA").save(buf, format="PNG")
    fitted_bytes, _ = _fit_crop_to_card(buf.getvalue(), crop_mime="image/png")

    out_arr = np.array(Image.open(io.BytesIO(fitted_bytes)).convert("RGBA"))
    ys, xs = np.where(out_arr[:, :, 3] > 0)
    top, bot = int(ys.min()), int(ys.max())
    left, right = int(xs.min()), int(xs.max())
    # Interior region away from 4px border should be solidly healed (well above 0/180, allowing minor Lanczos ringing around 250)
    interior = out_arr[top + 25:bot - 25, left + 25:right - 25, 3]
    assert int(interior.min()) >= 235, f"Expected tiny pinhole and soft core healed to >=235, got min={int(interior.min())}"
