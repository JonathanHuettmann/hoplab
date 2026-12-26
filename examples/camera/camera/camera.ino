// SPDX-License-Identifier: GPL-3.0-or-later
// Camera for the HopLab camera ring: Seeed XIAO ESP32S3 Sense, records video and photos on a memory card.
//
// Wiring, for each of the two cameras (they share the two lines):
//   output "Video" of the flight controller   -> D0
//   output "Shutter" of the flight controller -> D1
//   5V -> 5V, GND -> GND
// The outputs are servo signals: 1000 us is off, 2000 us is on. Without a signal nothing is recorded.
//
// Arduino: board "XIAO_ESP32S3", PSRAM "OPI PSRAM". Memory card up to 32 GB, formatted as FAT32.
// Files: V0001.AVI is a video (motion JPEG), P0001.JPG a photo.
#include <SD.h>
#include <SPI.h>
#include <esp_camera.h>

const int VIDEO = D0, SHUTTER = D1, CARD = 21, LAMP = LED_BUILTIN;  // lamp: on while recording, blinks if something is wrong
const bool MIRROR = false;  // true for the camera behind the mirror: turns its picture the right way round

// --- Servo signals, measured by interrupts so that recording does not disturb them
struct Input {
  int pin;
  volatile uint32_t rise, width, seen;
  bool on() const { return seen && millis() - seen < 200 && width > 1500 && width < 2500; }
};
Input video{VIDEO}, shutter{SHUTTER};
void IRAM_ATTR edge(void* p) {
  Input& in = *static_cast<Input*>(p);
  if (digitalRead(in.pin)) in.rise = micros();
  else { in.width = micros() - in.rise; in.seen = millis(); }
}

// --- Video file. The sizes in the header are brought up to date every two seconds, so a hard landing costs little
File avi;
uint32_t frames, bytes, started, saved, longest;
uint16_t wide, high;
int number;

void put4(uint8_t* at, uint32_t v) { for (int i = 0; i < 4; i++) at[i] = v >> (8 * i); }
void header() {
  uint8_t h[224] = {};
  const uint32_t ms = max<uint32_t>(1, millis() - started), us = frames ? 1000ULL * ms / frames : 66667;
  auto tag = [&](int at, const char* t) { memcpy(h + at, t, 4); };
  auto val = [&](int at, uint32_t v) { put4(h + at, v); };
  tag(0, "RIFF"); val(4, 216 + bytes); tag(8, "AVI ");
  tag(12, "LIST"); val(16, 192); tag(20, "hdrl");
  tag(24, "avih"); val(28, 56); val(32, us); val(48, frames); val(56, 1); val(60, longest); val(64, wide); val(68, high);
  tag(88, "LIST"); val(92, 116); tag(96, "strl");
  tag(100, "strh"); val(104, 56); tag(108, "vids"); tag(112, "MJPG"); val(128, us); val(132, 1000000); val(140, frames); val(144, longest); val(148, 0xFFFFFFFF);
  h[160] = wide; h[161] = wide >> 8; h[162] = high; h[163] = high >> 8;
  tag(164, "strf"); val(168, 40); val(172, 40); val(176, wide); val(180, high); h[184] = 1; h[186] = 24; tag(188, "MJPG"); val(192, wide * high * 3);
  tag(212, "LIST"); val(216, 4 + bytes); tag(220, "movi");
  const uint32_t end = avi.position();
  avi.seek(0); avi.write(h, sizeof h);
  if (end > sizeof h) avi.seek(end);
  avi.flush();
}
void startVideo() {
  char name[16]; snprintf(name, sizeof name, "/V%04d.AVI", ++number);
  avi = SD.open(name, "w+");
  frames = bytes = longest = 0; started = saved = millis();
  if (avi) header();
}
void addFrame(const camera_fb_t* f) {
  uint8_t h[8]; const uint32_t odd = f->len & 1;
  memcpy(h, "00dc", 4); put4(h + 4, f->len);
  avi.write(h, 8); avi.write(f->buf, f->len);
  if (odd) avi.write((uint8_t)0);
  wide = f->width; high = f->height; longest = max<uint32_t>(longest, f->len);
  frames++; bytes += 8 + f->len + odd;
  if (millis() - saved > 2000) { saved = millis(); header(); }
}
void stopVideo() { header(); avi.close(); Serial.printf("video %d: %lu frames\n", number, (unsigned long)frames); }

void fail(const char* why) { for (;;) { Serial.println(why); digitalWrite(LAMP, !digitalRead(LAMP)); delay(150); } }

void setup() {
  Serial.begin(115200);
  pinMode(LAMP, OUTPUT); digitalWrite(LAMP, HIGH);  // off
  for (Input* in : {&video, &shutter}) { pinMode(in->pin, INPUT_PULLDOWN); attachInterruptArg(in->pin, edge, in, CHANGE); }

  camera_config_t c = {};
  c.ledc_channel = LEDC_CHANNEL_0; c.ledc_timer = LEDC_TIMER_0;
  c.pin_pwdn = c.pin_reset = -1; c.pin_xclk = 10; c.pin_sccb_sda = 40; c.pin_sccb_scl = 39;
  c.pin_d7 = 48; c.pin_d6 = 11; c.pin_d5 = 12; c.pin_d4 = 14; c.pin_d3 = 16; c.pin_d2 = 18; c.pin_d1 = 17; c.pin_d0 = 15;
  c.pin_vsync = 38; c.pin_href = 47; c.pin_pclk = 13;
  c.xclk_freq_hz = 20000000; c.pixel_format = PIXFORMAT_JPEG; c.frame_size = FRAMESIZE_HD; c.jpeg_quality = 10;
  c.fb_count = 3; c.fb_location = CAMERA_FB_IN_PSRAM; c.grab_mode = CAMERA_GRAB_LATEST;
  if (!psramFound() || esp_camera_init(&c) != ESP_OK) fail("no camera");
  if (sensor_t* s = esp_camera_sensor_get(); s && MIRROR) s->set_hmirror(s, !s->status.hmirror);
  if (!SD.begin(CARD, SPI, 20000000)) fail("no memory card");
  File root = SD.open("/");
  for (File f = root.openNextFile(); f; f = root.openNextFile()) number = max(number, atoi(f.name() + 1));
  Serial.println("ready");
}

void loop() {
  static bool pressed;
  const bool film = video.on(), press = shutter.on();
  if (film && !avi) startVideo();
  if (!film && avi) stopVideo();
  digitalWrite(LAMP, avi ? LOW : HIGH);
  if (camera_fb_t* f = esp_camera_fb_get()) {
    if (avi) addFrame(f);
    if (press && !pressed) {
      char name[16]; snprintf(name, sizeof name, "/P%04d.JPG", ++number);
      if (File p = SD.open(name, FILE_WRITE)) { p.write(f->buf, f->len); p.close(); }
    }
    esp_camera_fb_return(f);
  }
  pressed = press;
}
