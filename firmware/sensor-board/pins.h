// SPDX-License-Identifier: GPL-3.0-or-later
// Which pin does what. Both boards have an RP2040.
#pragma once
#include <Arduino.h>
#include <SPI.h>
#include <Wire.h>

#define VERSION "1"

#if defined(ARDUINO_ADAFRUIT_QTPY_RP2040)
#define BOARD "QT Py RP2040"
#define ROCKET Serial2  // TX and RX
#define ROCKET_TX 20
#define ROCKET_RX 5
#define BUS Wire1  // STEMMA QT plug
#define BUS_SDA 22
#define BUS_SCL 23
#define GPS_PORT Serial1
#define GPS_TX 28        // A1, to RX of the GPS
#define GPS_RX 29        // A0, to TX of the GPS
#define LOAD_DATA 27     // A2, HX711 DAT
#define LOAD_CLOCK 26    // A3, HX711 CLK
#define THERMO_CS 24     // SDA, MAX31855 CS
#define RTD_CS 25        // SCL, MAX31865 CS
#define MIC_CLOCK 24     // SDA, SPH0645 BCLK. LRCL goes to the pin after it: SCL
#define MIC_DATA 4       // MI, SPH0645 DOUT
#elif defined(ARDUINO_RASPBERRY_PI_PICO)
#define BOARD "Raspberry Pi Pico"
#define ROCKET Serial1
#define ROCKET_TX 0
#define ROCKET_RX 1
#define BUS Wire
#define BUS_SDA 4
#define BUS_SCL 5
#define GPS_PORT Serial2
#define GPS_TX 8
#define GPS_RX 9
#define LOAD_DATA 14
#define LOAD_CLOCK 15
#define THERMO_CS 17
#define RTD_CS 20
#define MIC_CLOCK 10     // LRCL goes to GP11
#define MIC_DATA 12
#else
#error "Choose the board Adafruit QT Py RP2040 or Raspberry Pi Pico, or add its pins to pins.h"
#endif
// SPI uses the usual pins of the board: SCK, MISO, MOSI
