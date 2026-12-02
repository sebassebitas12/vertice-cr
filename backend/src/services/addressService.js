const { sequelize, UserAddress } = require('../models');
const { AppError } = require('../utils/errors');

function formatAddress(addr) {
  return {
    id: addr.id,
    label: addr.label,
    recipientName: addr.recipient_name,
    phoneCr: addr.phone_cr,
    province: addr.province,
    canton: addr.canton,
    district: addr.district,
    addressDetails: addr.address_details,
    postalCode: addr.postal_code || null,
    isDefault: Boolean(addr.is_default),
    createdAt: addr.created_at,
  };
}

async function listMyAddresses(userId) {
  const rows = await UserAddress.findAll({
    where: { user_id: userId },
    order: [
      ['is_default', 'DESC'],
      ['created_at', 'DESC'],
    ],
  });
  return rows.map(formatAddress);
}

async function createAddress(userId, payload) {
  return sequelize.transaction(async (transaction) => {
    const existingCount = await UserAddress.count({
      where: { user_id: userId },
      transaction,
    });
    const shouldBeDefault = Boolean(payload.isDefault) || existingCount === 0;

    if (shouldBeDefault) {
      await UserAddress.update(
        { is_default: false },
        { where: { user_id: userId }, transaction }
      );
    }

    const created = await UserAddress.create(
      {
        user_id: userId,
        label: payload.label,
        recipient_name: payload.recipientName,
        phone_cr: payload.phoneCr,
        province: payload.province,
        canton: payload.canton,
        district: payload.district,
        address_details: payload.addressDetails,
        postal_code: payload.postalCode || null,
        is_default: shouldBeDefault,
      },
      { transaction }
    );

    return formatAddress(created);
  });
}

async function updateAddress(userId, addressId, payload) {
  return sequelize.transaction(async (transaction) => {
    const addr = await UserAddress.findByPk(addressId, { transaction });
    if (!addr || addr.user_id !== userId) {
      throw new AppError('Dirección no encontrada', 404, 'ADDRESS_NOT_FOUND');
    }

    if (payload.isDefault === true) {
      await UserAddress.update(
        { is_default: false },
        { where: { user_id: userId }, transaction }
      );
    }

    await addr.update(
      {
        ...(payload.label !== undefined ? { label: payload.label } : {}),
        ...(payload.recipientName !== undefined
          ? { recipient_name: payload.recipientName }
          : {}),
        ...(payload.phoneCr !== undefined ? { phone_cr: payload.phoneCr } : {}),
        ...(payload.province !== undefined ? { province: payload.province } : {}),
        ...(payload.canton !== undefined ? { canton: payload.canton } : {}),
        ...(payload.district !== undefined ? { district: payload.district } : {}),
        ...(payload.addressDetails !== undefined
          ? { address_details: payload.addressDetails }
          : {}),
        ...(payload.postalCode !== undefined
          ? { postal_code: payload.postalCode }
          : {}),
        ...(payload.isDefault !== undefined
          ? { is_default: Boolean(payload.isDefault) }
          : {}),
      },
      { transaction }
    );

    return formatAddress(addr);
  });
}

async function setDefaultAddress(userId, addressId) {
  return sequelize.transaction(async (transaction) => {
    const addr = await UserAddress.findByPk(addressId, { transaction });
    if (!addr || addr.user_id !== userId) {
      throw new AppError('Dirección no encontrada', 404, 'ADDRESS_NOT_FOUND');
    }

    await UserAddress.update(
      { is_default: false },
      { where: { user_id: userId }, transaction }
    );
    await addr.update({ is_default: true }, { transaction });
    return formatAddress(addr);
  });
}

async function deleteAddress(userId, addressId) {
  const addr = await UserAddress.findByPk(addressId);
  if (!addr || addr.user_id !== userId) {
    throw new AppError('Dirección no encontrada', 404, 'ADDRESS_NOT_FOUND');
  }
  await addr.destroy();
  return { ok: true };
}

module.exports = {
  listMyAddresses,
  createAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
};
