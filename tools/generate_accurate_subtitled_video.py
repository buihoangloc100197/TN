import json
import os
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

# Danh sách 40 câu ca từ chuẩn xác 100% của tác giả Hoàng Lộc & Bản dịch Tiếng Anh nghệ thuật
ACCURATE_SEGMENTS = [
    {
        "index": 1,
        "start": 32.40,
        "end": 35.58,
        "sourceText": "Ở trên cao trăng với sao làm bạn.",
        "translatedText": "High above, the moon and stars are friends."
    },
    {
        "index": 2,
        "start": 36.22,
        "end": 39.66,
        "sourceText": "Ở dưới này anh đợi chờ một người thương.",
        "translatedText": "Down here, I'm waiting for the one I love."
    },
    {
        "index": 3,
        "start": 40.14,
        "end": 43.26,
        "sourceText": "Tình đơn phương nặng lòng người xa lạ.",
        "translatedText": "Unrequited love weighs heavily on a stranger's heart."
    },
    {
        "index": 4,
        "start": 43.70,
        "end": 48.08,
        "sourceText": "Cả chặng đường hết khóc lại cười.",
        "translatedText": "All along the road, tears turn into smiles."
    },
    {
        "index": 5,
        "start": 49.06,
        "end": 52.30,
        "sourceText": "Thế sự nhân sinh mấy ai hiểu chữ tình.",
        "translatedText": "In this fleeting life, few comprehend true love."
    },
    {
        "index": 6,
        "start": 53.20,
        "end": 56.06,
        "sourceText": "Đến bản thân còn chẳng hiểu nổi chính mình.",
        "translatedText": "Even I cannot truly understand myself."
    },
    {
        "index": 7,
        "start": 56.06,
        "end": 59.24,
        "sourceText": "Như con thiêu thân lao vào vùng ánh sáng.",
        "translatedText": "Like a moth blindly flying into the flame."
    },
    {
        "index": 8,
        "start": 60.32,
        "end": 64.28,
        "sourceText": "Như màn đêm dài chẳng thấy ánh mặt trời.",
        "translatedText": "Like an endless night devoid of sunlight."
    },
    {
        "index": 9,
        "start": 65.86,
        "end": 68.98,
        "sourceText": "Yêu một người nhưng chỉ đứng phía sau.",
        "translatedText": "Loving someone, yet only standing in the shadows."
    },
    {
        "index": 10,
        "start": 69.90,
        "end": 73.24,
        "sourceText": "Vì bản thân anh chẳng phải kẻ được chọn.",
        "translatedText": "Because I am not the chosen one."
    },
    {
        "index": 11,
        "start": 73.24,
        "end": 77.28,
        "sourceText": "Người ta chung đôi sưởi ấm lại cõi lòng.",
        "translatedText": "They walk together, warming each other's hearts."
    },
    {
        "index": 12,
        "start": 77.64,
        "end": 80.86,
        "sourceText": "Còn anh một mình ôm khoảng trống mênh mông.",
        "translatedText": "While I stand alone, embracing the vast void."
    },
    {
        "index": 13,
        "start": 80.86,
        "end": 84.16,
        "sourceText": "Yêu một người nhưng chỉ đứng phía sau.",
        "translatedText": "Loving someone, yet only standing behind."
    },
    {
        "index": 14,
        "start": 85.22,
        "end": 88.86,
        "sourceText": "Nhìn em hạnh phúc dẫu tim này rỉ máu.",
        "translatedText": "Seeing your happiness, even though my heart bleeds."
    },
    {
        "index": 15,
        "start": 88.96,
        "end": 92.14,
        "sourceText": "Thế sự nhân sinh mấy ai hiểu được chữ tình.",
        "translatedText": "In this fleeting life, who truly understands love?"
    },
    {
        "index": 16,
        "start": 92.88,
        "end": 98.30,
        "sourceText": "Đến chính bản thân còn lạc lối trong chính câu chuyện mình.",
        "translatedText": "When even I am lost inside my own story."
    },
    {
        "index": 17,
        "start": 115.64,
        "end": 118.94,
        "sourceText": "Ở trên cao trăng với sao làm bạn.",
        "translatedText": "High above, the moon and stars are friends."
    },
    {
        "index": 18,
        "start": 119.64,
        "end": 122.50,
        "sourceText": "Họ có nhau qua những ngày giông bão.",
        "translatedText": "They stay together through the stormiest days."
    },
    {
        "index": 19,
        "start": 123.20,
        "end": 126.30,
        "sourceText": "Còn dưới này anh đợi một người thương.",
        "translatedText": "And down here, I'm waiting for the one I love."
    },
    {
        "index": 20,
        "start": 126.76,
        "end": 129.84,
        "sourceText": "Người xa lạ ơi sao gieo lắm vấn vương.",
        "translatedText": "O dear stranger, why leave so much longing behind?"
    },
    {
        "index": 21,
        "start": 132.74,
        "end": 135.72,
        "sourceText": "Đường anh đi hết khóc rồi lại cười.",
        "translatedText": "On my lonely path, tears turn into laughter."
    },
    {
        "index": 22,
        "start": 136.28,
        "end": 140.04,
        "sourceText": "Biết người không thương sao lòng vẫn đợi.",
        "translatedText": "Knowing you don't love me, why does my heart still wait?"
    },
    {
        "index": 23,
        "start": 140.04,
        "end": 143.42,
        "sourceText": "Như con thiêu thân lao vào vùng ánh sáng.",
        "translatedText": "Like a moth blindly flying into the light."
    },
    {
        "index": 24,
        "start": 143.84,
        "end": 147.30,
        "sourceText": "Chấp nhận tro tàn chẳng oán trách lấy một lời.",
        "translatedText": "Accepting turning to ashes without a single blame."
    },
    {
        "index": 25,
        "start": 149.26,
        "end": 152.34,
        "sourceText": "Cả màn đêm dài cách biệt ánh mặt trời.",
        "translatedText": "All through the long night, far away from the sun."
    },
    {
        "index": 26,
        "start": 153.30,
        "end": 156.72,
        "sourceText": "Khoảng cách đôi mình là cả một đời chơi vơi.",
        "translatedText": "The distance between us is a lifetime of feeling lost and adrift."
    },
    {
        "index": 27,
        "start": 157.14,
        "end": 160.38,
        "sourceText": "Anh đâu muốn làm người đứng phía sau.",
        "translatedText": "I never wanted to be the one standing behind."
    },
    {
        "index": 28,
        "start": 161.29,
        "end": 164.03,
        "sourceText": "Vì vị trí ấy chẳng hề dành cho ai.",
        "translatedText": "Because that painful place was never meant for anyone."
    },
    {
        "index": 29,
        "start": 167.00,
        "end": 170.04,
        "sourceText": "Yêu một người nhưng chỉ đứng phía sau.",
        "translatedText": "Loving someone, yet only standing in the shadows."
    },
    {
        "index": 30,
        "start": 170.74,
        "end": 174.18,
        "sourceText": "Bản thân anh chẳng phải kẻ được chọn.",
        "translatedText": "I am simply not the chosen one."
    },
    {
        "index": 31,
        "start": 174.18,
        "end": 177.70,
        "sourceText": "Người ta chung đôi sưởi ấm lại cõi lòng.",
        "translatedText": "They walk together, warming each other's hearts."
    },
    {
        "index": 32,
        "start": 177.94,
        "end": 181.28,
        "sourceText": "Còn anh một mình ôm khoảng trống mênh mông.",
        "translatedText": "While I stand alone, embracing the vast void."
    },
    {
        "index": 33,
        "start": 181.84,
        "end": 185.12,
        "sourceText": "Yêu một người nhưng chỉ đứng phía sau.",
        "translatedText": "Loving someone, yet only standing behind."
    },
    {
        "index": 34,
        "start": 186.24,
        "end": 189.22,
        "sourceText": "Nhìn em hạnh phúc dẫu tim này rỉ máu.",
        "translatedText": "Seeing your happiness, even though my heart bleeds."
    },
    {
        "index": 35,
        "start": 189.43,
        "end": 192.57,
        "sourceText": "Thế sự nhân sinh mấy ai hiểu được chữ tình.",
        "translatedText": "In this fleeting life, who can truly understand love?"
    },
    {
        "index": 36,
        "start": 193.29,
        "end": 198.45,
        "sourceText": "Đến chính bản thân còn lạc lối trong chính câu chuyện mình.",
        "translatedText": "When even I am lost inside my own story."
    },
    {
        "index": 37,
        "start": 200.24,
        "end": 203.24,
        "sourceText": "Thế sự nhân sinh mấy ai hiểu được chữ tình.",
        "translatedText": "In this fleeting life, who truly comprehends love?"
    },
    {
        "index": 38,
        "start": 204.48,
        "end": 208.02,
        "sourceText": "Đến bản thân anh còn chẳng hiểu nổi chính mình.",
        "translatedText": "Even I cannot comprehend myself."
    },
    {
        "index": 39,
        "start": 208.66,
        "end": 211.76,
        "sourceText": "Chính là anh chẳng phải kẻ được chọn.",
        "translatedText": "It is I who am not the chosen one."
    },
    {
        "index": 40,
        "start": 211.76,
        "end": 218.57,
        "sourceText": "Nên phải đành đứng phía sau...",
        "translatedText": "So I must resign myself to standing behind..."
    }
]


def format_srt_time(sec: float) -> str:
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def format_ass_time(sec: float) -> str:
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    cs = int(round((sec - int(sec)) * 100))
    if cs >= 100:
        cs = 99
    return f"{h:01d}:{m:02d}:{s:02d}.{cs:02d}"


def write_srt(segments, path, use_trans=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        for seg in segments:
            txt = seg["translatedText"] if use_trans else seg["sourceText"]
            f.write(f"{seg['index']}\n")
            f.write(f"{format_srt_time(seg['start'])} --> {format_srt_time(seg['end'])}\n")
            f.write(f"{txt}\n\n")


def write_vtt(segments, path, use_trans=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("WEBVTT\n\n")
        for seg in segments:
            txt = seg["translatedText"] if use_trans else seg["sourceText"]
            st_str = format_srt_time(seg["start"]).replace(",", ".")
            ed_str = format_srt_time(seg["end"]).replace(",", ".")
            f.write(f"{seg['index']}\n")
            f.write(f"{st_str} --> {ed_str}\n")
            f.write(f"{txt}\n\n")


def write_ass(segments, ass_path, width=1280, height=720):
    os.makedirs(os.path.dirname(ass_path), exist_ok=True)
    header = f"""[Script Info]
Title: Ke Khong Duoc Chon - English Subtitles
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
PlayResX: {width}
PlayResY: {height}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: SingingSub,Segoe UI,30,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2.5,1.5,2,30,30,42,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    with open(ass_path, "w", encoding="utf-8") as f:
        f.write(header)
        for seg in segments:
            txt = seg["translatedText"].replace("\n", "\\N")
            st = format_ass_time(seg["start"])
            ed = format_ass_time(seg["end"])
            f.write(f"Dialogue: 0,{st},{ed},SingingSub,,0,0,0,,{txt}\n")


def main():
    proj_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    job_dir = os.path.join(proj_dir, "storage", "temp", "job_86E0D961-8371-4B63-B21E-0C708B75EB89_1794156787037")
    user_id = "69643623-B6AE-40EA-9C6E-E786CFF768E3"
    video_id = "86E0D961-8371-4B63-B21E-0C708B75EB89"

    ffmpeg_bin = os.path.join(proj_dir, "backend", "node_modules", "ffmpeg-static", "ffmpeg.exe")
    if not os.path.exists(ffmpeg_bin):
        ffmpeg_bin = "ffmpeg"

    # 1. Đường dẫn file phụ đề
    sub_dir = os.path.join(proj_dir, "storage", "subtitles", user_id)
    srt_trans = os.path.join(sub_dir, f"{video_id}_en-GB.srt")
    vtt_trans = os.path.join(sub_dir, f"{video_id}_en-GB.vtt")
    srt_orig = os.path.join(sub_dir, f"{video_id}_orig.srt")

    print("[1/4] Ghi các tệp phụ đề SRT & VTT chuẩn xác 100%...")
    write_srt(ACCURATE_SEGMENTS, srt_trans, use_trans=True)
    write_vtt(ACCURATE_SEGMENTS, vtt_trans, use_trans=True)
    write_srt(ACCURATE_SEGMENTS, srt_orig, use_trans=False)
    print("  -> Đã lưu phụ đề Tiếng Anh & Tiếng Việt chuẩn xác!")

    # 2. Tạo ASS Subtitle cho Hardsub
    ass_path = os.path.join(job_dir, "subtitles_accurate.ass")
    print("[2/4] Tạo tệp ASS Subtitle nghệ thuật...")
    write_ass(ACCURATE_SEGMENTS, ass_path, width=1280, height=720)

    # 3. Kết xuất video thành phẩm với ÂM THANH GỐC 100% + PHỤ ĐỀ TIẾNG ANH ĐỒNG BỘ
    out_video = os.path.join(proj_dir, "storage", "processed-videos", user_id, f"{video_id}_en-GB.mp4")
    clean_bg = os.path.join(job_dir, "clean_static_master.png")
    orig_audio = os.path.join(job_dir, "orig_stereo_44k.wav")

    print(f"[3/4] Đang render video MP4 hoàn thiện với ÂM THANH GỐC 100% & Sub Tiếng Anh...")
    ass_filter_path = os.path.abspath(ass_path).replace("\\", "/").replace(":", "\\:")
    cmd = [
        ffmpeg_bin, "-y",
        "-loop", "1",
        "-framerate", "25",
        "-i", clean_bg,
        "-i", orig_audio,
        "-vf", f"ass='{ass_filter_path}'",
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "libx264",
        "-tune", "stillimage",
        "-preset", "veryfast",
        "-crf", "19",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "256k",
        "-shortest",
        "-movflags", "+faststart",
        out_video,
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        print("Lỗi FFmpeg:", res.stderr.decode("utf-8", errors="replace"), file=sys.stderr)
        sys.exit(1)

    print(f"  -> Video đã xuất thành công: {out_video} ({os.path.getsize(out_video):,} bytes)")

    # 4. Lưu cấu hình JSON segments để cập nhật CSDL SQL Server
    json_path = os.path.join(job_dir, "accurate_segments.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(ACCURATE_SEGMENTS, f, ensure_ascii=False, indent=2)
    print("Hoàn tất kết xuất dữ liệu phụ đề và video thành phẩm!")


if __name__ == "__main__":
    main()
