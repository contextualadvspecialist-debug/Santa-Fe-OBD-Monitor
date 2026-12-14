# Add project specific ProGuard rules here.
# Keep usb-serial-for-android driver classes instantiated via reflection by UsbSerialProber
-keep class com.hoho.android.usbserial.driver.** { *; }
