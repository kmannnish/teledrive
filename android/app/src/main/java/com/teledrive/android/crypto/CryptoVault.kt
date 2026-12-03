package com.teledrive.android.crypto

import java.io.File
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Zero-knowledge AES-256-GCM encryption/decryption compatible with TeleDrive Web (crypto-vault.ts).
 * Format: [16-byte PBKDF2 salt][12-byte GCM IV][ciphertext + 16-byte GCM tag]
 */
object CryptoVault {
    private const val SALT_LEN = 16
    private const val IV_LEN = 12
    private const val ITERATIONS = 100_000

    private fun deriveKey(passphrase: String, salt: ByteArray): SecretKeySpec {
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val spec = PBEKeySpec(passphrase.toCharArray(), salt, ITERATIONS, 256)
        val secret = factory.generateSecret(spec)
        return SecretKeySpec(secret.encoded, "AES")
    }

    fun encryptFile(inputFile: File, outputFile: File, passphrase: String) {
        val rng = SecureRandom()
        val salt = ByteArray(SALT_LEN).also { rng.nextBytes(it) }
        val iv = ByteArray(IV_LEN).also { rng.nextBytes(it) }
        val key = deriveKey(passphrase, salt)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plainBytes = inputFile.readBytes()
        val cipherBytes = cipher.doFinal(plainBytes)

        outputFile.outputStream().use { out ->
            out.write(salt)
            out.write(iv)
            out.write(cipherBytes)
        }
    }

    fun decryptFile(inputFile: File, outputFile: File, passphrase: String) {
        val all = inputFile.readBytes()
        require(all.size > SALT_LEN + IV_LEN) { "Encrypted file is corrupted or too small." }

        val salt = all.copyOfRange(0, SALT_LEN)
        val iv = all.copyOfRange(SALT_LEN, SALT_LEN + IV_LEN)
        val cipherBytes = all.copyOfRange(SALT_LEN + IV_LEN, all.size)

        val key = deriveKey(passphrase, salt)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        val plain = cipher.doFinal(cipherBytes)
        outputFile.writeBytes(plain)
    }
}
