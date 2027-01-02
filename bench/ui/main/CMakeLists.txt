# The board this firmware is for (main/board.h): POCKON_BOARD names a board's id in boards/*/board.json, and its
# board_<id>.c is built. The reference board by default. Each board builds in its own folder (idf.py -B build-<id>).
set(board "$ENV{POCKON_BOARD}")
if(board STREQUAL "")
  set(board "waveshare-154")
endif()
if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/board_${board}.c")
  message(FATAL_ERROR "POCKON_BOARD is \"${board}\": there is no main/board_${board}.c")
endif()

file(GLOB lua "${CMAKE_CURRENT_LIST_DIR}/../../../gadget/lua/*.c")
idf_component_register(SRCS "main.c" "remote.c" "board_${board}.c" "net.c" "port.c" "flash.c" "plugin_port.c" "motion.c" "../../../gadget/src/cloud.c" "../../../gadget/src/sound.c" "../../../gadget/src/talk.c" "../../../gadget/src/ask.c" "../../../gadget/src/rec.c" "../../../gadget/src/sha256.c" "../../../gadget/src/boot.c" "../../../gadget/src/gfx.c"
                            "../../../gadget/src/ui.c" "../../../gadget/src/ui_assets.c"
                            "../../../gadget/src/text.c" "../../../gadget/src/text_table.c" "../../../gadget/src/wifi.c" "../../../gadget/src/drain.c" "../../../gadget/src/notices.c" "../../../gadget/src/plugins.c" "../../../gadget/src/script.c" ${lua}
                       INCLUDE_DIRS "../../../gadget/include" "../../../gadget/lua"
                       PRIV_REQUIRES esp_ringbuf esp_lcd esp_driver_spi esp_driver_gpio esp_driver_i2s esp_driver_i2c
                                     esp_driver_ledc esp_driver_usb_serial_jtag esp_adc esp_timer esp_hw_support esp_wifi esp_netif esp_event
                                     nvs_flash lwip esp_psram esp_http_server esp_http_client mbedtls app_update esp_partition)

# The setup page, one for each language (pk_language_codes), packed as it is served.
idf_build_get_property(python PYTHON)
set(page "${CMAKE_CURRENT_LIST_DIR}/../../../gadget/web/setup.html")
set(pack "${CMAKE_CURRENT_LIST_DIR}/../../../tools/pack_page.py")
foreach(language pt-BR en fr)
  set(packed "${CMAKE_CURRENT_BINARY_DIR}/setup.${language}.gz")
  add_custom_command(OUTPUT "${packed}" COMMAND ${python} "${pack}" "${page}" ${language} "${packed}"
                     DEPENDS "${page}" "${pack}" VERBATIM)
  add_custom_target("setup_page_${language}" DEPENDS "${packed}")
  target_add_binary_data(${COMPONENT_LIB} "${packed}" BINARY DEPENDS "setup_page_${language}")
endforeach()

# The core's large state that needs no speed goes to PSRAM: internal RAM is for Wi-Fi, TLS and drawing.
set_source_files_properties("../../../gadget/src/ui.c" "../../../gadget/src/boot.c" "../../../gadget/src/talk.c" "../../../gadget/src/ask.c" "../../../gadget/src/rec.c" "../../../gadget/src/drain.c" "../../../gadget/src/notices.c" "../../../gadget/src/cloud.c" PROPERTIES COMPILE_OPTIONS
                            "-include;esp_attr.h;-DPK_SLOW_RAM=EXT_RAM_BSS_ATTR")
# And what runs for each dot and letter of a picture goes to the internal RAM.
set_source_files_properties("../../../gadget/src/gfx.c" PROPERTIES COMPILE_OPTIONS "-include;esp_attr.h;-DPK_HOT=IRAM_ATTR")

# Lua, for the plugins written in it: whole numbers and fractions of 32 bits, as this chip has them.
set_source_files_properties(${lua} "../../../gadget/src/script.c" PROPERTIES COMPILE_OPTIONS "-DLUA_32BITS=1;-DLUAI_MAXCCALLS=60")
