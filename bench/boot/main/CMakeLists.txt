idf_component_register(SRCS "main.c" "../../../gadget/src/boot.c"
                       INCLUDE_DIRS "../../../gadget/include"
                       PRIV_REQUIRES esp_lcd esp_driver_spi esp_driver_gpio esp_driver_i2s esp_driver_i2c esp_timer esp_hw_support)
