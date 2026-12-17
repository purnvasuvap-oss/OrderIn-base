import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import routes from "../routes";
import { db, getAuthInfo, trySignInAnonymously } from "../firebase";
import { staffServerAuthEnabled } from "../utils/serverAuth";
import {
  collection,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  deleteField,
} from "firebase/firestore";
import storageService from "../services/storageService";
import { isOfferActive } from "../utils/expiryOffers";
import { revertExpiredOffers } from "../services/expiryOfferService";
import { getInventoryItemOptions } from "../services/menuInventoryService";
import { useNotification } from "../hooks/useNotification";
import AvailableDishesIcon from "./landingpage/Available_dishes.svg";
import CategoryIcon from "./landingpage/category.svg";
import PromotionsIcon from "./landingpage/Promotions.svg";
import TotalDishesIcon from "./landingpage/Total_Dishes.svg";
const RESTAURANT_NUMBER = import.meta.env.VITE_RESTAURANT_NUMBER || "0";

import "./MenuPage.css";
import ExtraChargesEditor from "../components/BillingSettings/ExtraChargesEditor";
import { cleanExtraCharges } from "../components/BillingSettings/billingSettingsModel";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { ShownDiscountField, RealOfferField } from "../components/DishPriceOffers/DishPriceOffers";
// Placeholder images for the item images (use actual image paths or URLs)
const imageBase64 = {
  biryani: "/images/placeholder.jpg", // Replace with actual image path
  chickenBurger: "/images/placeholder.jpg",
  vegFriedRice: "/images/placeholder.jpg",
  chickenManchuria: "/images/placeholder.jpg",
  gobiManchuria: "/images/placeholder.jpg",
  redVelvetCake: "/images/placeholder.jpg",
  splDumBiryani: "/images/placeholder.jpg",
  gobiRice: "/images/placeholder.jpg",
  chocolateDessert: "/images/placeholder.jpg",
};

const TYPE_VEG = "Veg";
const TYPE_NON_VEG = "Non-Veg";

const normalizeMenuType = (value) => {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  return normalized.includes("non") ? TYPE_NON_VEG : TYPE_VEG;
};

const sanitizePriceInput = (value) => {
  const raw = String(value ?? "");
  const cleaned = raw.replace(/[^\d.]/g, "");
  if (!cleaned) return "";

  const [wholePart = "", ...decimalParts] = cleaned.split(".");
  const whole = wholePart.replace(/^0+(?=\d)/, "");

  if (!cleaned.includes(".")) {
    return whole;
  }

  const decimals = decimalParts.join("").slice(0, 2);
  return `${whole || "0"}.${decimals}`;
};

const normalizePrice = (value) => {
  const sanitized = sanitizePriceInput(value);
  if (!sanitized) return "0";
  return sanitized.endsWith(".") ? sanitized.slice(0, -1) || "0" : sanitized;
};

const priceToNumber = (value) => {
  const parsed = Number.parseFloat(normalizePrice(value));
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatSteppedPrice = (value) => {
  const rounded = Math.round(Math.max(0, value) * 100) / 100;
  return rounded.toFixed(2);
};

const generateCustomizationId = () =>
  `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const generateOptionId = () =>
  `opt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const generateRecipeLineId = () =>
  `recipe-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const MenuPage = () => {
  const navigate = useNavigate();
  const { addActivity } = useNotification();
  const [menuItems, setMenuItems] = useState([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingIndex, setEditingIndex] = useState(null); // single-row edit index (null = none)
  const [editedItems, setEditedItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null); // { type: 'success'|'error', message: string }
  const [menuNotice, setMenuNotice] = useState(null);
  const [allVegMode, setAllVegMode] = useState(false);
  const [isApplyingAllVeg, setIsApplyingAllVeg] = useState(false);
  const isEditingMenu = isAdding || editingIndex !== null || isSaving;
  const editModeLabel = isAdding
    ? "Adding new menu item"
    : editingIndex !== null
      ? "Editing menu item"
      : "";
  const activeEditItem = editedItems[0] || {};
  const activeEditorImage =
    activeEditItem.image ||
    activeEditItem.image_url ||
    activeEditItem.oldImage ||
    "";
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [selectedAvailability, setSelectedAvailability] = useState("All");
  const [vegOnlyFilter, setVegOnlyFilter] = useState(false);
  const [showAllVegConfirm, setShowAllVegConfirm] = useState(false);
  const [inventoryOptions, setInventoryOptions] = useState([]);

  // Put prices back for expiry offers whose time is up (no scheduled job).
  useEffect(() => {
    revertExpiredOffers().catch((e) => console.warn("Could not end expired offers:", e));
  }, []);

  useEffect(() => {
    getInventoryItemOptions()
      .then(setInventoryOptions)
      .catch((error) => console.error("Error loading inventory items for recipe editor:", error));
  }, []);

  useEffect(() => {
    if (!menuNotice) return undefined;

    const timer = window.setTimeout(() => {
      setMenuNotice(null);
    }, 3500);

    return () => window.clearTimeout(timer);
  }, [menuNotice]);

  const showMenuNotice = (message, type) => {
    setMenuNotice({ id: Date.now(), message, type });
  };

  const handlePriceChange = (value) => {
    handleDraftChange("price", sanitizePriceInput(value));
  };

  const handlePriceStep = (direction) => {
    const nextPrice = priceToNumber(activeEditItem.price) + direction;
    handleDraftChange("price", formatSteppedPrice(nextPrice));
  };

  const handleTypeToggle = () => {
    const currentType = normalizeMenuType(activeEditItem.type);
    handleDraftChange(
      "type",
      currentType === TYPE_NON_VEG ? TYPE_VEG : TYPE_NON_VEG,
    );
  };

  const handleAllVegToggle = async (checked) => {
    if (!checked) {
      setAllVegMode(false);
      return;
    }

    const itemsToUpdate = menuItems.filter(
      (item) => item.id && normalizeMenuType(item.type) !== TYPE_VEG,
    );
    if (itemsToUpdate.length === 0) {
      setAllVegMode(true);
      return;
    }

    // Don't flip local state until the writes are known to have succeeded —
    // this is a destructive bulk mutation, so the UI shouldn't claim "All Veg"
    // is applied for items whose Firestore write actually failed.
    setIsApplyingAllVeg(true);
    try {
      const menuCollection = collection(
        db,
        "Restaurant",
        APP_RESTAURANT_ID,
        "menu",
      );
      const results = await Promise.allSettled(
        itemsToUpdate.map((item) =>
          updateDoc(doc(menuCollection, item.id), { type: TYPE_VEG }),
        ),
      );
      const succeededIds = new Set(
        itemsToUpdate
          .filter((_, i) => results[i].status === "fulfilled")
          .map((item) => item.id),
      );
      const failedCount = itemsToUpdate.length - succeededIds.size;

      setMenuItems((current) =>
        current.map((item) =>
          succeededIds.has(item.id) ? { ...item, type: TYPE_VEG } : item,
        ),
      );
      setEditedItems((current) =>
        current.map((item) =>
          succeededIds.has(item.id) ? { ...item, type: TYPE_VEG } : item,
        ),
      );
      setAllVegMode(failedCount === 0);

      if (failedCount === 0) {
        setSaveStatus({
          type: "success",
          message: "All menu items are set to Veg.",
        });
        setTimeout(() => setSaveStatus(null), 4000);
      } else {
        setSaveStatus({
          type: "error",
          message: `${failedCount} item(s) failed to update to Veg. The rest were applied — please retry.`,
        });
        setTimeout(() => setSaveStatus(null), 6000);
      }
    } catch (error) {
      console.error("Error setting all menu items to veg:", error);
      setSaveStatus({
        type: "error",
        message: "Error setting all menu items to Veg: " + error.message,
      });
      setTimeout(() => setSaveStatus(null), 6000);
    } finally {
      setIsApplyingAllVeg(false);
    }
  };

  const handleBackToDashboard = () => {
    sessionStorage.removeItem("menuAuth");
    navigate(routes.dashboard, { replace: true });
  };

  // Fetch menu items from Firestore on component mount
  useEffect(() => {
    const fetchMenuItems = async () => {
      try {
        const menuCollection = collection(
          db,
          "Restaurant",
          APP_RESTAURANT_ID,
          "menu",
        );
        const menuSnapshot = await getDocs(menuCollection);
        const items = menuSnapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        setMenuItems(items);
        setAllVegMode(
          items.every((item) => normalizeMenuType(item.type) === TYPE_VEG),
        );
      } catch (error) {
        console.error("Error fetching menu items:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchMenuItems();
  }, []);

  // Batch editing has been removed. Use per-row Edit buttons instead.

  // Edit a single row in-place without making all rows editable.
  // Takes the item's Firestore doc id (not a table-row index) — the table can be
  // showing a filtered/searched subset, whose row positions don't line up with
  // indices into the full `menuItems` array.
  const handleEditRow = (itemId) => {
    const rowIndex = menuItems.findIndex((m) => m.id === itemId);
    if (rowIndex === -1) return;
    setIsAdding(false);
    setEditingIndex(rowIndex);
    const item = menuItems[rowIndex] || {};
    const single = {
      ...item,
      type: normalizeMenuType(item.type),
      price: normalizePrice(item.price),
      oldImage: item.image_url || item.image || null,
      // store previous firebase storage path (if any) so we can delete on replace
      oldImagePath: item.image_path || null,
      customizations: Array.isArray(item.customizations)
        ? item.customizations.map((group) => ({
            id: group.id || generateCustomizationId(),
            label: group.label || "",
            options: (group.options || []).map((opt) =>
              typeof opt === "string"
                ? { id: generateOptionId(), name: opt, price: "0" }
                : {
                    id: generateOptionId(),
                    name: opt.name ?? opt.label ?? "",
                    price: sanitizePriceInput(opt.price ?? 0) || "0",
                  },
            ),
          }))
        : [],
      recipe: Array.isArray(item.recipe)
        ? item.recipe.map((line) => ({
            id: line.id || generateRecipeLineId(),
            itemId: line.itemId || "",
            quantity: String(line.quantity ?? ""),
            unit: line.unit || "",
          }))
        : [],
    };
    setEditedItems([single]);
  };

  const handleAdd = () => {
    const newItem = {
      category: "",
      name: "",
      image: "",
      price: "",
      promotions: false,
      availability: "Yes",
      description: "",
      type: TYPE_VEG,
      customizations: [],
      recipe: [],
    };
    setIsAdding(true);
    setEditingIndex(null);
    setEditedItems([newItem]);
  };

  // Video uploads are no longer supported in the project. Removed uploadWithRetry and all video handling.

  const handleSave = async () => {
    setIsSaving(true);
    setSaveStatus(null);
    try {
      console.log("Starting save process...");
      // Prepare a local copy of edited items so we can adjust behavior (image uploads only)
      let itemsToProcess = editedItems.map((i) => ({ ...i }));
      itemsToProcess = itemsToProcess.map((item) => ({
        ...item,
        price: normalizePrice(item.price),
        extraCharges: cleanExtraCharges(item.extraCharges),
        type: allVegMode ? TYPE_VEG : normalizeMenuType(item.type),
        customizations: Array.isArray(item.customizations)
          ? item.customizations
              .map((group) => ({
                id: group.id || generateCustomizationId(),
                label: String(group.label || "").trim(),
                options: (group.options || [])
                  .map((opt) => ({
                    name: String(opt.name || "").trim(),
                    price: priceToNumber(opt.price),
                  }))
                  .filter((opt) => opt.name),
              }))
              .filter((group) => group.label && group.options.length > 0)
          : [],
        recipe: Array.isArray(item.recipe)
          ? item.recipe
              .map((line) => {
                const option = inventoryOptions.find((o) => o.id === line.itemId);
                return {
                  itemId: line.itemId || "",
                  itemName: option?.name || line.itemId || "",
                  quantity: priceToNumber(line.quantity),
                  unit: line.unit || option?.unit || "",
                };
              })
              .filter((line) => line.itemId && line.quantity > 0)
          : [],
      }));

      // Validate edited items. Only require an image for NEW items (no id).
      // For existing items, allow partial updates (updating fields without providing an image).
      for (const [idx, item] of itemsToProcess.entries()) {
        if (!String(item.name || "").trim()) {
          setSaveStatus({
            type: "error",
            message: "Item name is required.",
          });
          setIsSaving(false);
          setTimeout(() => setSaveStatus(null), 6000);
          return;
        }

        const isNew = !item.id;
        const hasNewFile = Boolean(item.imageFile);
        const hasDataUrl =
          item.image &&
          typeof item.image === "string" &&
          item.image.startsWith("data:");
        let hasExistingImage =
          Boolean(item.image_url) ||
          (item.image &&
            typeof item.image === "string" &&
            item.image.startsWith("http")) ||
          hasDataUrl;

        // If this is a single-row edit, fallback to the original menuItems entry for the image if needed
        if (!hasExistingImage && editingIndex !== null) {
          const original = menuItems[editingIndex];
          if (
            original &&
            (original.image_url ||
              (original.image &&
                typeof original.image === "string" &&
                (original.image.startsWith("http") ||
                  original.image.startsWith("data:"))))
          ) {
            hasExistingImage = true;
          }
        }

        // Secondary fallback: find original by id
        if (!hasExistingImage && item.id) {
          const originalById = menuItems.find((m) => m.id === item.id);
          if (
            originalById &&
            (originalById.image_url ||
              (originalById.image &&
                typeof originalById.image === "string" &&
                (originalById.image.startsWith("http") ||
                  originalById.image.startsWith("data:"))))
          ) {
            hasExistingImage = true;
          }
        }

        // Enforce image only for new items
        if (isNew && !hasExistingImage && !hasNewFile) {
          setSaveStatus({
            type: "error",
            message: "Image is required for new items.",
          });
          setIsSaving(false);
          setTimeout(() => setSaveStatus(null), 6000);
          return;
        }

        // For existing items: do not require image; proceed with partial updates
      }

      const menuCollection = collection(
        db,
        "Restaurant",
        APP_RESTAURANT_ID,
        "menu",
      );
      console.log("Menu collection:", menuCollection);
      const savedMenuActivities = [];

      for (const item of itemsToProcess) {
        console.log("Processing item:", item);
        const { id, imageFile, image, ...data } = item;
        let imageUrl = item.image_url || image || null; // prefer canonical field for display

        // Do NOT delete the old storage image before uploading the new one.
        // We'll delete the previous image only after a successful upload below to avoid data loss on upload failure.
        if (imageFile && (item.oldImageDeleteHash || item.oldImageId)) {
          // Legacy external image metadata found — automatic deletion is skipped for safety
          console.warn(
            "Legacy external image metadata present on item; automatic deletion is skipped.",
          );
        }

        // Prepare canonical image metadata placeholders
        let image_id = data.image_id || data.imageId || null;
        let image_delete_hash =
          data.image_delete_hash || data.imageDeleteUrl || null;
        let image_name = data.image_name || data.imageName || null;
        let image_url = data.image_url || data.image || null;

        // Accept File object or data URL (base64) for uploading
        const uploadInput =
          imageFile ||
          (typeof item.image === "string" && item.image.startsWith("data:")
            ? item.image
            : null);
        if (uploadInput) {
          try {
            console.log(
              "Uploading image to Firebase Storage (menu/images):",
              uploadInput && uploadInput.name
                ? `${uploadInput.name} (${(uploadInput.size / 1024).toFixed(2)}KB)`
                : typeof uploadInput === "string"
                  ? "(data-url or url)"
                  : uploadInput,
            );
            const result = await storageService.uploadFile(
              uploadInput,
              "menu/images",
              RESTAURANT_NUMBER,
            );
            image_url = result.image_url || null;
            const image_path = result.image_path || null;
            image_name = result.image_name || null;
            console.log(
              "Firebase upload success:",
              image_url,
              image_path,
              image_name,
            );

            // Delete old firebase image if present and replaced
            if (item.oldImagePath) {
              try {
                await storageService.deleteFileByPath(item.oldImagePath);
                console.log(
                  "Deleted old firebase image at path:",
                  item.oldImagePath,
                );
              } catch (delErr) {
                console.warn(
                  "Failed to delete previous firebase image (not fatal):",
                  delErr,
                );
              }
            }

            // Set canonical fields; image_path stored as a dedicated field
            image_delete_hash = null;
            image_id = null;
            image_name = image_name || null;
            // Attach the storage path into a dedicated field
            // We'll write image_path into Firestore below as part of itemData
            item._image_path_for_save = image_path;

            // If the upload didn't produce a URL, treat as error
            if (!image_url) {
              console.error(
                "Firebase upload completed but returned no image URL:",
                result,
              );
              setSaveStatus({
                type: "error",
                message:
                  "Image upload did not return a URL. Please try a different file.",
              });
              setIsSaving(false);
              return;
            }
          } catch (uploadError) {
            console.error(
              "Error uploading image to Firebase Storage:",
              uploadError,
            );

            // If unauthorized, attempt a one-time anonymous sign-in (dev-friendly) and retry once
            const isAuthError =
              uploadError &&
              (uploadError.code === "storage/unauthorized" ||
                (uploadError.message || "")
                  .toLowerCase()
                  .includes("permission"));
            if (isAuthError) {
              console.warn(
                "Upload failed due to authorization; attempting anonymous sign-in and retry...",
              );
              try {
                // With server staff sign-in the owner/manager token is what the Storage
                // rules accept; an anonymous sign-in would replace it and still be refused.
                const res = staffServerAuthEnabled()
                  ? { success: false, error: "server staff sign-in is on" }
                  : await trySignInAnonymously();
                if (res && res.success) {
                  console.log(
                    "Anonymous sign-in succeeded; retrying upload once...",
                  );
                  try {
                    const retryResult = await storageService.uploadFile(
                      uploadInput,
                      "menu/images",
                      RESTAURANT_NUMBER,
                    );
                    image_url = retryResult.image_url || null;
                    const image_path = retryResult.image_path || null;
                    image_name = retryResult.image_name || null;
                    console.log(
                      "Retry upload success:",
                      image_url,
                      image_path,
                      image_name,
                    );
                    item._image_path_for_save = image_path;
                  } catch (retryErr) {
                    console.error("Retry upload failed:", retryErr);
                    const msg =
                      retryErr && retryErr.message
                        ? retryErr.message
                        : "Image upload failed. Please try again.";
                    setSaveStatus({
                      type: "error",
                      message: "Image upload failed: " + msg,
                    });
                    setIsSaving(false);
                    return;
                  }
                } else {
                  console.warn(
                    "Anonymous sign-in attempt failed:",
                    res && res.error,
                  );
                }
              } catch (signErr) {
                console.warn(
                  "Anonymous sign-in attempt threw an error:",
                  signErr,
                );
              }
            }

            const msg =
              uploadError && uploadError.message
                ? uploadError.message
                : "Image upload failed. Please try again.";
            setSaveStatus({
              type: "error",
              message: "Image upload failed: " + msg,
            });
            setIsSaving(false);
            return; // abort save on upload failure to avoid saving without an image
          }
        }

        // Videos are not supported. Construct item data with canonical image fields only.
        const itemData = {
          ...data,
          image_id,
          image_url,
          image_delete_hash,
          image_name,
          image_path: item._image_path_for_save || data.image_path || null,
        };
        itemData.price = normalizePrice(itemData.price);
        itemData.type = allVegMode
          ? TYPE_VEG
          : normalizeMenuType(itemData.type);
        // Remove legacy external-only fields if present (cleanup on write)
        delete itemData.imageDeleteUrl;
        delete itemData.imageId;
        console.log("Item data to save:", itemData);

        // Estimate final document size in bytes and abort early if it would exceed Firestore's limit
        const MAX_FIRESTORE_DOC_BYTES = 1048576; // 1 MiB
        const RESERVED_BYTES = 50000; // safe reserve for other fields/metadata
        const MAX_DOC_BYTES = MAX_FIRESTORE_DOC_BYTES - RESERVED_BYTES;
        const estimateBytes = (obj) => {
          try {
            const str = JSON.stringify(obj);
            return typeof TextEncoder !== "undefined"
              ? new TextEncoder().encode(str).length
              : str.length;
          } catch (e) {
            return 0;
          }
        };

        const docSize = estimateBytes(itemData);
        if (docSize > MAX_DOC_BYTES) {
          const sizeMB = (docSize / (1024 * 1024)).toFixed(2);
          const maxMB = (MAX_DOC_BYTES / (1024 * 1024)).toFixed(2);
          console.error(
            `Estimated document size ${sizeMB} MB exceeds allowed ${maxMB} MB`,
          );
          setSaveStatus({
            type: "error",
            message: `Document too large to save (${sizeMB} MB). Use smaller images.`,
          });
          setIsSaving(false);
          return;
        }

        // Perform the Firestore write with explicit error handling for document-size issues
        try {
          if (id) {
            console.log("Updating existing item with ID:", id);
            await updateDoc(doc(menuCollection, id), itemData);

            // Remove legacy image/video fields to enforce canonical schema
            try {
              await updateDoc(doc(menuCollection, id), {
                image: deleteField(),
                imageId: deleteField(),
                imageDeleteUrl: deleteField(),
                imageName: deleteField(),
                videos: deleteField(),
                oldVideos: deleteField(),
              });
            } catch (cleanupErr) {
              console.warn(
                "Failed to remove legacy fields from document:",
                cleanupErr,
              );
            }
          } else {
            console.log("Adding new item");
            const addedDocRef = await addDoc(menuCollection, itemData);
            const addedItemName = itemData.name || "Item";
            savedMenuActivities.push({
              message: `${addedItemName} has been added to menu.`,
              type: "menu_add",
              itemId: addedDocRef.id,
              itemName: addedItemName,
            });
          }
        } catch (fireErr) {
          console.error("Firestore write error:", fireErr);
          const serverMsg =
            fireErr && fireErr.message ? fireErr.message : String(fireErr);
          const isSizeError =
            serverMsg.includes("exceeds the maximum allowed size") ||
            serverMsg.includes("TOO_LARGE");
          const friendlyMsg = isSizeError
            ? "Document too large to write to Firestore. Use smaller images."
            : "Error writing to Firestore: " + serverMsg;
          setSaveStatus({ type: "error", message: friendlyMsg });
          setIsSaving(false);
          throw new Error(friendlyMsg);
        }
      }
      // Refetch to get updated data with IDs
      console.log("Refetching items...");
      const menuSnapshot = await getDocs(menuCollection);
      const updatedItems = menuSnapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      console.log("Updated items:", updatedItems);
      setMenuItems(updatedItems);
      setIsAdding(false);
      setEditingIndex(null);
      if (savedMenuActivities.length > 0) {
        const noticeMessage =
          savedMenuActivities.length === 1
            ? savedMenuActivities[0].message
            : `${savedMenuActivities.length} menu items have been added to menu.`;
        showMenuNotice(noticeMessage, "menu_add");

        for (const activity of savedMenuActivities) {
          await addActivity(activity.message, {
            persist: true,
            type: activity.type,
            source: "menu",
            itemId: activity.itemId,
            itemName: activity.itemName,
          });
        }
      }
      setSaveStatus({
        type: "success",
        message: "Menu items saved successfully.",
      });
      // clear success message after a short delay
      setTimeout(() => setSaveStatus(null), 4000);
      setIsSaving(false);
    } catch (error) {
      console.error("Error saving menu items:", error);
      setSaveStatus({
        type: "error",
        message: "Error saving menu items: " + error.message,
      });
      setIsSaving(false);
      setTimeout(() => setSaveStatus(null), 6000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setIsAdding(false);
    setEditingIndex(null);
    setEditedItems([]);
  };

  const handleDraftChange = (field, value) => {
    setEditedItems((current) => [{ ...(current[0] || {}), [field]: value }]);
  };

  const handleAddCustomizationGroup = () => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      return [
        {
          ...draft,
          customizations: [
            ...groups,
            { id: generateCustomizationId(), label: "", options: [] },
          ],
        },
      ];
    });
  };

  const handleRemoveCustomizationGroup = (groupIndex) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      return [
        {
          ...draft,
          customizations: groups.filter((_, idx) => idx !== groupIndex),
        },
      ];
    });
  };

  const handleCustomizationGroupChange = (groupIndex, field, value) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      const nextGroups = groups.map((group, idx) =>
        idx === groupIndex ? { ...group, [field]: value } : group,
      );
      return [{ ...draft, customizations: nextGroups }];
    });
  };

  const handleAddOption = (groupIndex) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      const nextGroups = groups.map((group, idx) =>
        idx === groupIndex
          ? {
              ...group,
              options: [
                ...(group.options || []),
                { id: generateOptionId(), name: "", price: "0" },
              ],
            }
          : group,
      );
      return [{ ...draft, customizations: nextGroups }];
    });
  };

  const handleRemoveOption = (groupIndex, optionIndex) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      const nextGroups = groups.map((group, idx) =>
        idx === groupIndex
          ? {
              ...group,
              options: (group.options || []).filter(
                (_, oIdx) => oIdx !== optionIndex,
              ),
            }
          : group,
      );
      return [{ ...draft, customizations: nextGroups }];
    });
  };

  const handleOptionChange = (groupIndex, optionIndex, field, value) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const groups = Array.isArray(draft.customizations)
        ? draft.customizations
        : [];
      const nextGroups = groups.map((group, idx) => {
        if (idx !== groupIndex) return group;
        const nextOptions = (group.options || []).map((opt, oIdx) =>
          oIdx === optionIndex
            ? {
                ...opt,
                [field]: field === "price" ? sanitizePriceInput(value) : value,
              }
            : opt,
        );
        return { ...group, options: nextOptions };
      });
      return [{ ...draft, customizations: nextGroups }];
    });
  };

  const handleAddRecipeLine = () => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const lines = Array.isArray(draft.recipe) ? draft.recipe : [];
      const firstOption = inventoryOptions[0];
      return [
        {
          ...draft,
          recipe: [
            ...lines,
            {
              id: generateRecipeLineId(),
              itemId: firstOption?.id || "",
              quantity: "",
              unit: firstOption?.unit || "",
            },
          ],
        },
      ];
    });
  };

  const handleRemoveRecipeLine = (lineIndex) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const lines = Array.isArray(draft.recipe) ? draft.recipe : [];
      return [{ ...draft, recipe: lines.filter((_, idx) => idx !== lineIndex) }];
    });
  };

  const handleRecipeLineChange = (lineIndex, field, value) => {
    setEditedItems((current) => {
      const draft = current[0] || {};
      const lines = Array.isArray(draft.recipe) ? draft.recipe : [];
      const nextLines = lines.map((line, idx) => {
        if (idx !== lineIndex) return line;
        if (field === "itemId") {
          const option = inventoryOptions.find((o) => o.id === value);
          return { ...line, itemId: value, unit: option?.unit || line.unit };
        }
        if (field === "quantity") {
          return { ...line, quantity: sanitizePriceInput(value) };
        }
        return { ...line, [field]: value };
      });
      return [{ ...draft, recipe: nextLines }];
    });
  };

  const handleDraftFileChange = (field, file) => {
    setEditedItems((current) => [
      { ...(current[0] || {}), [`${field}File`]: file },
    ]);
  };

  const handleInputChange = (rowIndex, field, value) => {
    if (editingIndex !== null) {
      if (rowIndex !== editingIndex) return;
      handleDraftChange(field, value);
    }
  };

  const handleFileChange = (rowIndex, field, file) => {
    if (editingIndex !== null) {
      if (rowIndex !== editingIndex) return;
      handleDraftFileChange(field, file);
    }
  };

  // Takes the item's Firestore doc id (not a table-row index) — see handleEditRow
  // for why: the table can be showing a filtered/searched subset.
  const handleDelete = async (itemId) => {
    if (isEditingMenu) return;

    try {
      const index = menuItems.findIndex((m) => m.id === itemId);
      const itemToDelete = menuItems[index];
      if (!itemToDelete) return;

      if (itemToDelete.id) {
        // Delete associated image if it's stored on Firebase Storage
        if (itemToDelete.image_path) {
          try {
            await storageService.deleteFileByPath(itemToDelete.image_path);
            console.log(
              "Deleted firebase image via stored path:",
              itemToDelete.image_path,
            );
          } catch (err) {
            console.error(
              "Error deleting firebase image via stored path:",
              err,
            );
          }
        } else if (
          itemToDelete.image &&
          itemToDelete.image.startsWith(
            "https://firebasestorage.googleapis.com",
          )
        ) {
          console.warn(
            "Found a legacy Firebase-hosted image URL; automatic deletion is disabled unless storage path is known.",
          );
        }

        const menuCollection = collection(
          db,
          "Restaurant",
          APP_RESTAURANT_ID,
          "menu",
        );
        await deleteDoc(doc(menuCollection, itemToDelete.id));
      }
      const updatedItems = [...menuItems];
      updatedItems.splice(index, 1);
      setMenuItems(updatedItems);
      // Adjust single-row edit index if necessary
      if (editingIndex !== null) {
        if (index === editingIndex) {
          // Deleted the row being edited — clear edit state
          setEditingIndex(null);
          setEditedItems([]);
          setIsAdding(false);
        } else if (index < editingIndex) {
          // Row removed above the editing index — shift the index down
          setEditingIndex(editingIndex - 1);
        }
      }

      const deletedItemName = itemToDelete.name || "Item";
      const deletionMessage = `${deletedItemName} has been deleted from menu.`;
      showMenuNotice(deletionMessage, "menu_delete");
      await addActivity(deletionMessage, {
        persist: true,
        type: "menu_delete",
        source: "menu",
        itemId: itemToDelete.id || null,
        itemName: deletedItemName,
      });
    } catch (error) {
      console.error("Error deleting menu item:", error);
    }
  };
  const filteredItems = menuItems.filter((item) => {
    const matchesSearch =
      item.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.category?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesCategory =
      selectedCategory === "All" || item.category === selectedCategory;

    const matchesAvailability =
      selectedAvailability === "All" ||
      item.availability === selectedAvailability;

    const matchesVeg =
      !vegOnlyFilter || normalizeMenuType(item.type) === TYPE_VEG;

    return matchesSearch && matchesCategory && matchesAvailability && matchesVeg;
  });
  return (
    <div className="menu-management-container">
      {/* --- TOP HEADER ROW: Back Button and Title --- */}
      <div className="menu-header">
        {/* TOP ROW */}
        <div className="menu-header-bar">
          <button className="btn-back" onClick={handleBackToDashboard}>
            Back
          </button>

          <h1 className="h1-page-title">Menu Management</h1>

          <div style={{ display: "flex", alignItems: "start", gap: 10 }}>
            <div className="header-actions">
              {isEditingMenu ? (
                <>
                  <button
                    className="btn-primary menu-save-btn"
                    onClick={handleSave}
                    disabled={isSaving}
                  >
                    {isSaving ? "SAVING..." : "SAVE"}
                  </button>
                  <button
                    className="btn-primary menu-cancel-btn"
                    onClick={handleCancel}
                    disabled={isSaving}
                  >
                    CANCEL
                  </button>
                </>
              ) : (
                <>
                  <button className="btn-primary" onClick={handleAdd}>
                    + Add Menu Item
                  </button>
                  <button
                    className="btn-primary"
                    onClick={() => navigate(routes.promotions)}
                  >
                    Create Promotions
                  </button>
                </>
              )}
            </div>

            <label className="menu-all-veg-control">
              <input
                type="checkbox"
                checked={allVegMode}
                onChange={(e) => {
                  if (e.target.checked) {
                    // Marking everything Veg overwrites every non-veg item
                    // in the database — confirm first so an accidental
                    // click can't do this. Un-checking has no destructive
                    // effect (it never reverted items), so it applies
                    // immediately.
                    setShowAllVegConfirm(true);
                  } else {
                    handleAllVegToggle(false);
                  }
                }}
                disabled={isSaving || isApplyingAllVeg}
              />
              <span>All Veg</span>
            </label>
          </div>
        </div>
      </div>

      {saveStatus && (
        <div
          style={{
            margin: "8px 0",
            color: saveStatus.type === "success" ? "#155724" : "#721c24",
            background: saveStatus.type === "success" ? "#d4edda" : "#f8d7da",
            padding: "8px 12px",
            borderRadius: 4,
          }}
        >
          {saveStatus.message}
        </div>
      )}

      {menuNotice && (
        <div
          className={`menu-action-toast menu-action-toast--${menuNotice.type === "menu_delete" ? "delete" : "add"}`}
          role="status"
          aria-live="polite"
        >
          <strong>Menu updated</strong>
          <span>{menuNotice.message}</span>
        </div>
      )}

      {isEditingMenu && (
        <section className="menu-editor-panel" aria-label={editModeLabel}>
          <div className="menu-editor-header">
            <div>
              <span className="menu-editor-kicker">
                {isAdding ? "New item" : "Selected item"}
              </span>
              <h2>
                {isAdding
                  ? "Add Menu Item"
                  : activeEditItem.name
                    ? `Edit ${activeEditItem.name}`
                    : "Edit Menu Item"}
              </h2>
            </div>
            <span className="menu-editor-state">
              {isSaving
                ? "Saving"
                : isAdding
                  ? "Draft"
                  : `Row ${editingIndex + 1}`}
            </span>
          </div>

          <div className="menu-editor-grid">
            <label className="menu-editor-field">
              <span>Category</span>
              <input
                className="menu-editor-control"
                type="text"
                value={activeEditItem.category || ""}
                onChange={(e) => handleDraftChange("category", e.target.value)}
                placeholder="Starters"
              />
            </label>

            <label className="menu-editor-field">
              <span>Item Name</span>
              <input
                className="menu-editor-control"
                type="text"
                value={activeEditItem.name || ""}
                onChange={(e) => handleDraftChange("name", e.target.value)}
                placeholder="Paneer Tikka"
              />
            </label>

            <label className="menu-editor-field">
              <span>Price</span>
              <div className="menu-price-stepper">
                <button
                  type="button"
                  onClick={() => handlePriceStep(-0.01)}
                  disabled={isSaving}
                >
                  -
                </button>
                <input
                  type="text"
                  inputMode="decimal"
                  value={sanitizePriceInput(activeEditItem.price)}
                  onChange={(e) => handlePriceChange(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => handlePriceStep(0.01)}
                  disabled={isSaving}
                >
                  +
                </button>
              </div>
            </label>

            {!allVegMode && (
              <div className="menu-editor-field">
                <span>Type</span>
                <div className="menu-type-toggle">
                  <span
                    className={
                      normalizeMenuType(activeEditItem.type) === TYPE_VEG
                        ? "active"
                        : ""
                    }
                  >
                    Veg
                  </span>
                  <button
                    type="button"
                    className={`menu-type-switch ${normalizeMenuType(activeEditItem.type) === TYPE_NON_VEG ? "is-nonveg" : ""}`}
                    role="switch"
                    aria-checked={
                      normalizeMenuType(activeEditItem.type) === TYPE_NON_VEG
                    }
                    onClick={handleTypeToggle}
                    disabled={isSaving}
                  >
                    <span></span>
                  </button>
                  <span
                    className={
                      normalizeMenuType(activeEditItem.type) === TYPE_NON_VEG
                        ? "active"
                        : ""
                    }
                  >
                    Non-Veg
                  </span>
                </div>
              </div>
            )}

            <label className="menu-editor-field">
              <span>Availability</span>
              <select
                className="menu-editor-control"
                value={activeEditItem.availability || ""}
                onChange={(e) =>
                  handleDraftChange("availability", e.target.value)
                }
              >
                <option value="">Select</option>
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </label>

            <div className="menu-editor-field menu-editor-toggle-field">
              <span>Promotions</span>
              <div className="menu-editor-toggle-row">
                <strong>
                  {activeEditItem.promotions ? "Enabled" : "Disabled"}
                </strong>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={Boolean(activeEditItem.promotions)}
                    onChange={(e) =>
                      handleDraftChange("promotions", e.target.checked)
                    }
                  />
                  <span className="slider round"></span>
                </label>
              </div>
            </div>


            <ShownDiscountField item={activeEditItem} onChange={handleDraftChange} />

            <RealOfferField item={activeEditItem} onChange={handleDraftChange} />

            <div className="menu-editor-field menu-editor-image-field">
              <span>Item Image</span>
              <div className="menu-editor-image-card">
                {activeEditorImage ? (
                  <img
                    src={activeEditorImage}
                    alt=""
                    className="menu-editor-image-preview"
                  />
                ) : (
                  <div className="menu-editor-image-empty">Image</div>
                )}
                <div className="menu-editor-image-meta">
                  <label className="menu-editor-upload">
                    Choose Image
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files[0];
                        if (file) {
                          handleDraftFileChange("image", file);
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            handleDraftChange("image", event.target.result);
                          };
                          reader.readAsDataURL(file);
                        }
                      }}
                    />
                  </label>
                  {activeEditItem.imageFile && (
                    <small>{activeEditItem.imageFile.name}</small>
                  )}
                </div>
              </div>
            </div>

            <label className="menu-editor-field menu-editor-description-field">
              <span>Description</span>
              <textarea
                className="menu-editor-control menu-editor-textarea"
                value={activeEditItem.description || ""}
                onChange={(e) =>
                  handleDraftChange("description", e.target.value)
                }
                rows="4"
                placeholder="Short item description"
              />
            </label>

            <ExtraChargesEditor
              value={activeEditItem.extraCharges}
              onChange={(rows) => handleDraftChange("extraCharges", rows)}
            />
            <div className="menu-editor-field menu-customizations-field">
              <span>Customizations / Specializations</span>
              <div className="menu-customizations-builder">
                {(activeEditItem.customizations || []).length === 0 && (
                  <p className="menu-customizations-empty">
                    No customizations yet. Customers will see generic
                    defaults based on category until you add one.
                  </p>
                )}
                {(activeEditItem.customizations || []).map((group, idx) => (
                  <div className="menu-customization-group" key={group.id}>
                    <div className="menu-customization-group-header">
                      <input
                        className="menu-editor-control menu-customization-label"
                        type="text"
                        value={group.label}
                        onChange={(e) =>
                          handleCustomizationGroupChange(
                            idx,
                            "label",
                            e.target.value,
                          )
                        }
                        placeholder="e.g. Spice Level"
                      />
                      <button
                        type="button"
                        className="menu-customization-remove"
                        onClick={() => handleRemoveCustomizationGroup(idx)}
                        aria-label="Remove customization group"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="menu-customization-options-list">
                      {(group.options || []).map((opt, oIdx) => (
                        <div
                          className="menu-customization-option-row"
                          key={opt.id}
                        >
                          <input
                            className="menu-editor-control menu-customization-option-name"
                            type="text"
                            value={opt.name}
                            onChange={(e) =>
                              handleOptionChange(
                                idx,
                                oIdx,
                                "name",
                                e.target.value,
                              )
                            }
                            placeholder="e.g. Large"
                          />
                          <div className="menu-customization-option-price">
                            <span>+₹</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={opt.price}
                              onChange={(e) =>
                                handleOptionChange(
                                  idx,
                                  oIdx,
                                  "price",
                                  e.target.value,
                                )
                              }
                              placeholder="0"
                            />
                          </div>
                          <button
                            type="button"
                            className="menu-customization-option-remove"
                            onClick={() => handleRemoveOption(idx, oIdx)}
                            aria-label="Remove option"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="menu-customization-add-option"
                        onClick={() => handleAddOption(idx)}
                      >
                        + Add Option
                      </button>
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  className="menu-customization-add"
                  onClick={handleAddCustomizationGroup}
                >
                  + Add Customization Group
                </button>
              </div>
            </div>

            <div className="menu-editor-field menu-customizations-field">
              <span>Recipe (Inventory Ingredients)</span>
              <div className="menu-customizations-builder">
                {inventoryOptions.length === 0 && (
                  <p className="menu-customizations-empty">
                    No inventory items found yet — add stock in Inventory Management first.
                  </p>
                )}
                {inventoryOptions.length > 0 && (activeEditItem.recipe || []).length === 0 && (
                  <p className="menu-customizations-empty">
                    Not linked to inventory yet. Stock won't be auto-deducted for this dish until you add
                    ingredients below.
                  </p>
                )}
                {(activeEditItem.recipe || []).map((line, idx) => (
                  <div className="menu-customization-option-row" key={line.id}>
                    <select
                      className="menu-editor-control"
                      value={line.itemId}
                      onChange={(e) => handleRecipeLineChange(idx, "itemId", e.target.value)}
                    >
                      <option value="">Select ingredient</option>
                      {inventoryOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                    <div className="menu-customization-option-price">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.quantity}
                        onChange={(e) => handleRecipeLineChange(idx, "quantity", e.target.value)}
                        placeholder="Qty per dish"
                      />
                      <span>{line.unit || ""}</span>
                    </div>
                    <button
                      type="button"
                      className="menu-customization-option-remove"
                      onClick={() => handleRemoveRecipeLine(idx)}
                      aria-label="Remove ingredient"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="menu-customization-add"
                  onClick={handleAddRecipeLine}
                  disabled={inventoryOptions.length === 0}
                >
                  + Add Ingredient
                </button>
              </div>
            </div>
          </div>

          <div className="menu-editor-footer">
            <span>{isAdding ? "New item draft" : "Unsaved item changes"}</span>
            <div className="menu-editor-actions">
              <button
                className="btn-primary menu-cancel-btn"
                onClick={handleCancel}
                disabled={isSaving}
              >
                CANCEL
              </button>
              <button
                className="btn-primary menu-save-btn"
                onClick={handleSave}
                disabled={isSaving}
              >
                {isSaving ? "SAVING..." : "SAVE ITEM"}
              </button>
            </div>
          </div>
        </section>
      )}
      <div className="stats-container">
        <div className="stat-card">
          <div className="stat-icon red">
            <img src={TotalDishesIcon} alt="" />
          </div>
          <div>
            <p>Total Dishes</p>
            <h2>{menuItems.length}</h2>
            <span>
              Across {new Set(menuItems.map((i) => i.category)).size} categories
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon green">
            <img src={CategoryIcon} alt="" />
          </div>
          <div>
            <p>Category Count</p>
            <h2>{new Set(menuItems.map((i) => i.category)).size}</h2>
            <span>Active categories</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon yellow">
            <img src={PromotionsIcon} alt="" />
          </div>
          <div>
            <p>Active Promotions</p>
            <h2>{menuItems.filter((i) => i.promotions).length}</h2>
            <span>Running Promotions</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-icon red">
            <img src={AvailableDishesIcon} alt="" />
          </div>
          <div>
            <p>Available dishes</p>
            <h2>{menuItems.filter((i) => i.availability === "Yes").length}</h2>
            <span>Are ready to serve/available</span>
          </div>
        </div>
      </div>

      {/* ================= FILTER BAR ================= */}
      <div className="filters-bar">
        {/* Search */}
        <div className="search-box has-clear">
          <span className="search-icon" aria-hidden="true">🔍</span>
          <input
            type="text"
            aria-label="Search dishes"
            placeholder="Search dish name..."
            value={searchTerm}
            className="search-input"
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          {searchTerm && (
            <button
              type="button"
              className="search-clear"
              aria-label="Clear search"
              onClick={(e) => {
                setSearchTerm("");
                e.currentTarget.parentElement.querySelector("input")?.focus();
              }}
            >
              ×
            </button>
          )}
        </div>

        {/* Category */}
        <select
          className="filter-dropdown"
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
        >
          <option value="All">All Categories</option>
          {[...new Set(menuItems.map((i) => i.category))].map((cat, i) => (
            <option key={i} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        {/* Availability */}
        <select
          className="filter-dropdown"
          value={selectedAvailability}
          onChange={(e) => setSelectedAvailability(e.target.value)}
        >
          <option value="All">Availability: All</option>
          <option value="Yes">Yes</option>
          <option value="No">No</option>
        </select>
        {/* Veg Only filter — display-only, does NOT change any data.
            (Previously this accidentally reused handleAllVegToggle, which
            bulk-overwrote every menu item's type to Veg in Firestore just
            from filtering the list — that bulk action now lives only on the
            standalone "All Veg" control below, behind a confirmation.) */}
        <label className="veg-toggle-ui">
          <input
            type="checkbox"
            checked={vegOnlyFilter}
            onChange={(e) => setVegOnlyFilter(e.target.checked)}
          />
          <span></span>
          <p>Veg Only</p>
        </label>

        {/* Reset */}
        <button
          className="reset-btn"
          onClick={() => {
            setSelectedCategory("All");
            setSelectedAvailability("All");
          }}
        >
          ⟳ Reset Filters
        </button>
      </div>
      <div className="menu-content-area">
        <div className="menu-table-wrapper">
          <div className="table-scroll-container">
            <table className="menu-table">
              <thead>
                <tr>
                  <th>
                    Category <span className="filter-icon"></span>
                  </th>

                  <th>Name</th>

                  <th>Item Image</th>

                  <th>Price</th>

                  <th className="promo-header">Promotions</th>

                  <th>Availability</th>

                  <th>Description</th>

                  <th>Customizations</th>

                  {!allVegMode && <th>Type</th>}

                  <th>Delete</th>
                </tr>
              </thead>

              <tbody>
                {filteredItems.map((item) => {
                  // editingIndex/handleEditRow/handleDelete all key off the item's
                  // Firestore doc id, not this row's position in filteredItems —
                  // filteredItems is a search/category subset whose positions
                  // don't line up with indices into the full menuItems array.
                  const rowIsEditing =
                    editingIndex !== null &&
                    menuItems[editingIndex]?.id === item.id;
                  return (
                    <tr
                      key={item.id}
                      className={rowIsEditing ? "menu-row-editing" : ""}
                    >
                      <td>{item.category}</td>

                      <td>
                        {item.name && item.name.length > 18
                          ? item.name.substring(0, 18) + "..."
                          : item.name}
                      </td>

                      <td>
                        <img
                          src={item.image_url || item.image}
                          alt={item.name}
                          className="item-img"
                        />
                      </td>

                      <td>{item.price}</td>

                      <td>
                        <label className="switch">
                          <input
                            type="checkbox"
                            checked={Boolean(item.promotions)}
                            onChange={(e) => {
                              const value = e.target.checked;
                              const updatedItems = [...menuItems];
                              const realIndex = updatedItems.findIndex(
                                (m) => m.id === item.id,
                              );
                              if (realIndex === -1) return;
                              updatedItems[realIndex].promotions = value;
                              setMenuItems(updatedItems);
                            }}
                            disabled={isEditingMenu}
                          />

                          <span className="slider round"></span>
                        </label>
                      </td>

                      <td>{item.availability}</td>

                      <td>
                        {item.description && item.description.length > 24
                          ? item.description.substring(0, 24) + "..."
                          : item.description}
                      </td>

                      <td>
                        {Array.isArray(item.recipe) && item.recipe.length > 0 && (
                          <span
                            className="menu-customizations-badge"
                            title={item.recipe
                              .map((r) => `${r.itemName || r.itemId}: ${r.quantity} ${r.unit || ""}`.trim())
                              .join(" • ")}
                            style={{ marginRight: 4 }}
                          >
                            🔗 Linked
                          </span>
                        )}
                        {Array.isArray(item.customizations) &&
                        item.customizations.length > 0 ? (
                          <span
                            className="menu-customizations-badge"
                            title={item.customizations
                              .map(
                                (g) =>
                                  `${g.label}: ${(g.options || [])
                                    .map((o) =>
                                      typeof o === "string"
                                        ? o
                                        : o.price
                                          ? `${o.name} (+₹${o.price})`
                                          : o.name,
                                    )
                                    .join(", ")}`,
                              )
                              .join(" • ")}
                          >
                            {item.customizations
                              .map((g) => g.label)
                              .filter(Boolean)
                              .join(", ")}
                          </span>
                        ) : (
                          <span className="menu-customizations-badge menu-customizations-badge--none">
                            Default
                          </span>
                        )}
                      </td>

                      {!allVegMode && <td>{normalizeMenuType(item.type)}</td>}

                      <td className="menu-actions-cell">
                        <button
                          className="btn-primary"
                          onClick={() => handleEditRow(item.id)}
                          disabled={isEditingMenu}
                        >
                          {rowIsEditing ? "Editing" : "Edit"}
                        </button>
                        <button
                          className="btn-primary"
                          onClick={() => handleDelete(item.id)}
                          disabled={isEditingMenu}
                          aria-disabled={isEditingMenu}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showAllVegConfirm && (
        <div
          className="menu-allveg-confirm-overlay"
          onClick={() => setShowAllVegConfirm(false)}
        >
          <div
            className="menu-allveg-confirm-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Mark every item as Veg?</h3>
            <p>
              This will overwrite every non-veg item on the menu to Veg. This
              can't be undone automatically — items would need to be switched
              back individually.
            </p>
            <div className="menu-allveg-confirm-actions">
              <button
                type="button"
                className="menu-allveg-confirm-btn menu-allveg-confirm-btn-ghost"
                onClick={() => setShowAllVegConfirm(false)}
                disabled={isApplyingAllVeg}
              >
                Cancel
              </button>
              <button
                type="button"
                className="menu-allveg-confirm-btn menu-allveg-confirm-btn-danger"
                onClick={() => {
                  setShowAllVegConfirm(false);
                  handleAllVegToggle(true);
                }}
                disabled={isApplyingAllVeg}
              >
                {isApplyingAllVeg ? "Applying…" : "Yes, mark all as Veg"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MenuPage;
