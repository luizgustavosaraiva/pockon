// SPDX-License-Identifier: AGPL-3.0-only (see this folder's LICENSE and the repository's NOTICE)
// Made by tools/gen_art.ts from agentes.chat's packages/ui/src/agent/engine.js. Do not edit by hand.
#pragma once
#include <stdint.h>

typedef enum { EYE_PILL, EYE_ARC, EYE_LID, EYE_CUP, EYE_SPIRAL, EYE_HEART, EYE_STAR, EYE_CROSS, EYE_RING, EYE_SLANT } eye_kind_t;
typedef struct { float w, h, cy; eye_kind_t kind; } eye_t;
typedef struct { const char *name; uint32_t top, bottom; } bot_color_t;
typedef struct { const char *name; eye_t left, right; } bot_eyes_t;
typedef struct { char letter; uint32_t rgb; } bot_ink_t;
typedef struct { const char *name; int8_t ox, oy, count; const char *const *rows; } bot_worn_t;

#define BODY_RADIUS 0.29f
#define BODY_CUT 0.054f
static const float EYE_X[2] = {0.375f, 0.625f};
static const eye_t EYE_WRITING = {0.15f, 0.065f, 0.52f, EYE_PILL};

static const bot_color_t COLORS[] = {
    {"sky", 0x8CC3FF, 0x0063D1},
    {"indigo", 0x7D8BFF, 0x3F4FD6},
    {"violet", 0xAE8CF7, 0x6E45D1},
    {"rose", 0xF58AA6, 0xC9406A},
    {"amber", 0xF3C25C, 0xC07D0B},
    {"green", 0x5FCF8B, 0x1F8A4C},
    {"teal", 0x4CD0C0, 0x0F8F86},
    {"graphite", 0x9A9A95, 0x4A4A47},
};

static const bot_eyes_t EYES[] = {
    {"round", {0.093f, 0.27f, 0.465f, EYE_PILL}, {0.093f, 0.27f, 0.465f, EYE_PILL}},
    {"dots", {0.093f, 0.12f, 0.48f, EYE_PILL}, {0.093f, 0.12f, 0.48f, EYE_PILL}},
    {"wide", {0.12f, 0.33f, 0.46f, EYE_PILL}, {0.12f, 0.33f, 0.46f, EYE_PILL}},
    {"happy", {0.15f, 0.09f, 0.45f, EYE_ARC}, {0.15f, 0.09f, 0.45f, EYE_ARC}},
    {"sleepy", {0.13f, 0.07f, 0.52f, EYE_LID}, {0.13f, 0.07f, 0.52f, EYE_LID}},
};

static const bot_eyes_t EXPRESSIONS[] = {
    {"closed", {0.17f, 0.08f, 0.5f, EYE_CUP}, {0.17f, 0.08f, 0.5f, EYE_CUP}},
    {"happy", {0.17f, 0.1f, 0.45f, EYE_ARC}, {0.17f, 0.1f, 0.45f, EYE_ARC}},
    {"dizzy", {0.23f, 0.23f, 0.465f, EYE_SPIRAL}, {0.23f, 0.23f, 0.465f, EYE_SPIRAL}},
    {"heart", {0.2f, 0.19f, 0.465f, EYE_HEART}, {0.2f, 0.19f, 0.465f, EYE_HEART}},
    {"star", {0.22f, 0.22f, 0.465f, EYE_STAR}, {0.22f, 0.22f, 0.465f, EYE_STAR}},
    {"cross", {0.16f, 0.16f, 0.465f, EYE_CROSS}, {0.16f, 0.16f, 0.465f, EYE_CROSS}},
    {"surprised", {0.17f, 0.23f, 0.46f, EYE_RING}, {0.17f, 0.23f, 0.46f, EYE_RING}},
    {"angry", {0.12f, 0.22f, 0.48f, EYE_SLANT}, {0.12f, 0.22f, 0.48f, EYE_SLANT}},
    {"wink", {0.093f, 0.27f, 0.465f, EYE_PILL}, {0.17f, 0.08f, 0.5f, EYE_CUP}},
};

// As the platform draws them on a dark ground.
static const bot_ink_t INKS[] = {
    {'K', 0x1D1D1B},
    {'k', 0x3A3A37},
    {'W', 0xFFFFFF},
    {'R', 0xD0473C},
    {'r', 0x9E3029},
    {'Y', 0xF2C14E},
    {'y', 0xC99A2E},
    {'P', 0xEC6F9A},
    {'p', 0xB9466F},
    {'B', 0x3B82C4},
    {'G', 0x23272E},
    {'g', 0x7D8796},
    {'N', 0xE0604F},
    {'n', 0xA84436},
    {'V', 0x8F6FF0},
    {'F', 0xFFFFFF},
    {'f', 0xF7C9DA},
    {'O', 0xF2C14E},
    {'M', 0x5B6270},
    {'L', 0x3FAE6A},
    {'H', 0xC9CED6},
    {'J', 0xC9CED6},
};

// A letter that is a checker of two others.
static const char CHECKS[][4] = {"cKk", "hYy", "sRr", "mNn"};

static const char *const ROWS_HAT[] = {
    "  KKKKKKKK  ",
    "  KkKKKKKK  ",
    "  KkKKKKKK  ",
    "  KKKKKKKK  ",
    "  RRRRRRRR  ",
    "KKKKKKKKKKKK",
    " KKKKKKKKKK ",
};
static const char *const ROWS_CAP[] = {
    "    GGgGGG        ",
    "  GGGgGGGGGG      ",
    " GGGGGGGGGGGG     ",
    " GGGGGGGGGGGGKKKKK",
};
static const char *const ROWS_HEADPHONES[] = {
    "     KKKKKKKK     ",
    "   KK        KK   ",
    "  K            K  ",
    " K              K ",
    " K              K ",
    "K                K",
    "K                K",
    "K                K",
    "KKK            KKK",
    "KgK            KgK",
    "KgK            KgK",
    "KgK            KgK",
    "KKK            KKK",
};
static const char *const ROWS_BOW[] = {
    "PP   PP",
    "PPP PPP",
    "PPPpPPP",
    "PPP PPP",
    "PP   PP",
};
static const char *const ROWS_CROWN[] = {
    "Y   YY   Y",
    "YY  YY  YY",
    "YhYYYYYYhY",
    "YYYRYYBYYY",
    "yyyyyyyyyy",
};
static const char *const ROWS_ANTENNA[] = {
    " AA ",
    "AAAA",
    " AA ",
    " kk ",
    " kk ",
    " kk ",
    "KKKK",
};
static const char *const ROWS_HEADSET[] = {
    "     HHHHHHHH     ",
    "   HH        HH   ",
    "  H            H  ",
    " H              H ",
    " H              H ",
    "H                H",
    "H                H",
    "H                H",
    "JKK              H",
    "JgK               ",
    "JgK               ",
    "JgK               ",
    "JKK               ",
    " k                ",
    " k                ",
    "  k               ",
    "   kkMM           ",
};
static const char *const ROWS_BEANIE[] = {
    "      WW      ",
    "     WWWW     ",
    "   NNNNNNNN   ",
    "  NNNNNNNNNN  ",
    " NNNNNNNNNNNN ",
    "mmmmmmmmmmmmmm",
    "mmmmmmmmmmmmmm",
};
static const char *const ROWS_PARTY[] = {
    "   W   ",
    "  WWW  ",
    "   V   ",
    "  VVV  ",
    "  YYY  ",
    " VVVVV ",
    " YYYYY ",
    "VVVVVVV",
};
static const char *const ROWS_FLOWER[] = {
    " FfF ",
    "FFOFF",
    "fOOOf",
    "FFOFF",
    " FfF ",
    "  L  ",
    " LL  ",
};
static const char *const ROWS_SCARF[] = {
    " ssssssssssssssss ",
    "RRRRRRRRRRRRRRRRRR",
    "ssssssssssssssssRR",
    "             RRR  ",
    "             sss  ",
    "             RRR  ",
    "             R R  ",
};

static const bot_worn_t WORN[] = {
    {"hat", 2, -6, 7, ROWS_HAT},
    {"cap", 1, -3, 4, ROWS_CAP},
    {"headphones", -1, -3, 13, ROWS_HEADPHONES},
    {"bow", 10, -3, 5, ROWS_BOW},
    {"crown", 3, -5, 5, ROWS_CROWN},
    {"antenna", 6, -6, 7, ROWS_ANTENNA},
    {"headset", -1, -3, 17, ROWS_HEADSET},
    {"beanie", 1, -5, 7, ROWS_BEANIE},
    {"party", 7, -8, 8, ROWS_PARTY},
    {"flower", 10, -3, 7, ROWS_FLOWER},
    {"scarf", -1, 12, 7, ROWS_SCARF},
};
