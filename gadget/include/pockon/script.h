// SPDX-License-Identifier: AGPL-3.0-only
// Plugins written in Lua (gadget/src/script.c). Their package has the script where others have the ELF.
#pragma once
#include "pockon/plugin.h"
#define PK_CHIP_ANY 0  // in the package's head: a script runs on every chip
#define PK_CODE_LUA "lua"  // the name of its CODE part
extern const pk_plugin_t pk_script_plugin;
